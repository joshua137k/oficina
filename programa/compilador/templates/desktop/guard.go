package main

// A ponte nativa só responde à página da própria app.
//
// As bibliotecas da janela põem as funções ligadas (window.__native_*) em qualquer página que abra nela,
// sem ver de onde vem. Há por isso duas defesas:
//  1. Chave: cada função ligada pede, como 1.º argumento, uma chave nova em cada execução. A chave só entra
//     nas páginas da origem da app (http://127.0.0.1:<porta>). Também só essas recebem respostas e eventos.
//     As páginas de uma atualização OTA têm a mesma origem, logo continuam a funcionar.
//  2. Navegação: a janela não sai da app. As ligações http(s) externas abrem no browser do sistema
//     (guardNavigation, em main_windows.go e main_linux.go).
// Não protege de código de fora que a app carregue na própria página (<script src="https://...">, XSS).

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/url"
	"reflect"
	"strings"
)

var errBridgeOrigin = errors.New("AppBridge: só a página da própria app pode usar a ponte nativa")

type guard struct {
	w      binder
	origin string
	key    string
}

func newGuard(w binder, origin string) *guard {
	return &guard{w: w, origin: origin, key: abToken() + abToken()}
}

// Só corre js se a página for da origem da app (location.origin não pode ser falsificado pela página).
func (g *guard) only(js string) string {
	o, _ := json.Marshal(g.origin)
	return "if(location.origin===" + string(o) + "){" + js + "\n}"
}

func (g *guard) Init(js string)    { g.w.Init(g.only(js)) }
func (g *guard) Eval(js string)    { g.w.Eval(g.only(js)) }
func (g *guard) Dispatch(f func()) { g.w.Dispatch(f) }

// Bind liga f com mais um argumento à frente: a chave. Sem ela, a Promise do JavaScript é rejeitada e f não corre.
func (g *guard) Bind(name string, f interface{}) error {
	v := reflect.ValueOf(f)
	if v.Kind() != reflect.Func || v.Type().IsVariadic() || v.Type().NumOut() > 2 {
		return errors.New("guard: função inválida em " + name)
	}
	t := v.Type()
	anyT, errT := reflect.TypeFor[any](), reflect.TypeFor[error]()
	in := []reflect.Type{reflect.TypeFor[string]()}
	for i := 0; i < t.NumIn(); i++ {
		in = append(in, t.In(i))
	}
	return g.w.Bind(name, reflect.MakeFunc(reflect.FuncOf(in, []reflect.Type{anyT, errT}, false), func(a []reflect.Value) []reflect.Value {
		val, err := reflect.New(anyT).Elem(), reflect.New(errT).Elem()
		if subtle.ConstantTimeCompare([]byte(a[0].String()), []byte(g.key)) != 1 {
			err.Set(reflect.ValueOf(errBridgeOrigin))
			return []reflect.Value{val, err}
		}
		for _, r := range v.Call(a[1:]) {
			if r.Type() == errT {
				err.Set(r)
			} else {
				val.Set(r)
			}
		}
		return []reflect.Value{val, err}
	}).Interface())
}

type navKind int

const (
	navApp      navKind = iota // página da app: fica na janela
	navExternal                // http(s) de outra origem: abre no browser do sistema
	navOther                   // about:, blob:, mailto:, tel:...: fica com o comportamento normal da janela
)

// Decide o destino de uma navegação da janela principal ou de um pedido de janela nova.
func classifyNav(origin, target string) navKind {
	u, err := url.Parse(strings.TrimSpace(target))
	if err != nil {
		// o browser aceita endereços que o Go recusa: na dúvida, um http(s) é externo
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(target)), "http") {
			return navExternal
		}
		return navOther
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return navOther
	}
	if u.Scheme+"://"+strings.ToLower(u.Host) == origin {
		return navApp
	}
	return navExternal
}

// Chamado pela janela antes de navegar. true = cancelar (o endereço, se for externo, já foi para o browser do sistema).
func divertNav(target string) bool {
	if classifyNav(appOrigin, target) != navExternal {
		return false
	}
	go func() { _ = openURL(target) }()
	return true
}
