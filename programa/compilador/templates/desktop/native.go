package main

// Módulos nativos: executáveis embutidos na app (pasta nativo/ do projeto), sem portas nem servidor.
//
// A app pede-os com AppBridge.native("nome"). Este ficheiro extrai o módulo para
// <dados da app>/native/<hash>/, confirma o hash, arranca-o escondido e fala com ele por stdin/stdout:
// um objeto JSON por linha (ver README, "Módulos nativos"). O módulo é um processo filho, por isso uma falha
// dele não fecha a app. Ao fechar a app, fecha-se o stdin, espera-se 3 s e termina-se o processo.
// O módulo corre com os direitos do utilizador.

import (
	"bufio"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

//go:embed all:native
var nativeFS embed.FS

const (
	natProtocol    = 1
	natMaxLine     = 16 << 20         // linha máxima do protocolo
	natReadyWait   = 30 * time.Second // folga para o antivírus examinar o executável na 1.ª vez
	natStopWait    = 3 * time.Second
	natFlushEvery  = 16 * time.Millisecond // eventos juntam-se por "frame"
	natBatchMax    = 512
	natBatchBytes  = 4 << 20
	natWriteQueue  = 1024
	natOutQueue    = 4096
	natLogMax      = 2 << 20
	natMaxModules  = 16
	natPendingMax  = 4096
	natEventBuffer = 256
)

var natNameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,39}$`)

// Origem da página da própria app (http://127.0.0.1:<porta>) e chave desta execução. A chave só chega às
// páginas dessa origem (ver natInitJS): uma página externa aberta na janela não a tem e não consegue usar o módulo.
var (
	appOrigin string
	natKey    string
)

type natFile struct {
	SHA256 string `json:"sha256"`
	Size   int64  `json:"size"`
}

type natManifestEntry struct {
	Exe   string             `json:"exe"`
	Hash  string             `json:"hash"` // hash da árvore (nomes + hashes), dá o nome da pasta
	Files map[string]natFile `json:"files"`
}

var (
	natMu       sync.Mutex
	natMods     = map[string]*natMod{} // por nome, só os que estão a correr
	natByInst   = map[string]*natMod{}
	natManifest map[string]natManifestEntry
	natManOnce  sync.Once
	natShutting bool
)

type natItem = map[string]any

type natMod struct {
	name    string
	inst    string // identificador da página que o usa (muda se a página recarregar)
	cmd     *exec.Cmd
	stdinW  io.WriteCloser
	wq      chan []byte
	out     chan natItem
	log     *os.File
	logPath string
	release func()

	mu      sync.Mutex
	seq     int64
	calls   map[int64]string // id do protocolo -> id da chamada no JS
	jsCalls map[string]int64
	closing bool

	readyCh   chan struct{}
	readyOnce sync.Once
	readyData json.RawMessage
	readyErr  string
	exited    chan struct{}
	exitCode  int
	exitMsg   string
	w         binder
}

func natErrJSON(msg string) string {
	b, _ := json.Marshal(map[string]string{"error": msg})
	return string(b)
}

func natHas(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func natLoadManifest() {
	natManOnce.Do(func() {
		natManifest = map[string]natManifestEntry{}
		if b, err := nativeFS.ReadFile("native/manifest.json"); err == nil {
			_ = json.Unmarshal(b, &natManifest)
		}
	})
}

// setupNative liga os módulos nativos à janela. Chamado por setupBridge.
func setupNative(w binder) {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	natKey = hex.EncodeToString(b)
	// A chave só é definida nas páginas da origem da app (também em iframes: o Init corre em todos).
	ob, _ := json.Marshal(appOrigin)
	kb, _ := json.Marshal(natKey)
	w.Init(`if(location.origin===` + string(ob) + `){window.__abNativeKey=` + string(kb) + `}`)
	w.Bind("__native_nativeOpen", func(id, p string) { go natOpen(w, id, p) })
	w.Bind("__native_nativeCall", func(id, p string) string { return natCall(id, p) })
	w.Bind("__native_nativeCancel", func(id, p string) { natCancel(id, p) })
	w.Bind("__native_nativeStop", func(id, p string) { go natStop(w, id, p) })
}

func natAuth(key string) string {
	if natKey == "" || subtle.ConstantTimeCompare([]byte(key), []byte(natKey)) != 1 {
		return "AppBridge.native: só a página da própria app pode usar módulos nativos"
	}
	if !natHas(appCfg.Permissions, "native") {
		return `AppBridge.native: a app não declarou "native" em "permissions" no app.json`
	}
	return ""
}

// Entrega itens ao JS por ordem: window.__abNative(inst, [itens]).
func natEval(w binder, inst string, items []natItem) {
	b, err := json.Marshal(items)
	if err != nil {
		return
	}
	ib, _ := json.Marshal(inst)
	js := "window.__abNative&&window.__abNative(" + string(ib) + "," + string(b) + ")"
	w.Dispatch(func() { w.Eval(js) })
}

func natReplyErr(w binder, inst, sid, msg string) {
	natEval(w, inst, []natItem{{"k": "r", "id": sid, "error": map[string]any{"message": msg}}})
}

// ───────────────────────── extração ─────────────────────────

func natHashFile(p string) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func natTreeHash(files map[string]natFile) string {
	names := make([]string, 0, len(files))
	for n := range files {
		names = append(names, n)
	}
	sort.Strings(names)
	h := sha256.New()
	for _, n := range names {
		fmt.Fprintf(h, "%s\x00%s\n", n, files[n].SHA256)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// Extrai o módulo (se faltar ou estiver alterado) e confirma o hash de cada ficheiro antes de o devolver.
func natExtract(name string, ent natManifestEntry) (dir string, exe string, err error) {
	if ent.Exe == "" || len(ent.Files) == 0 || ent.Hash == "" || natTreeHash(ent.Files) != ent.Hash {
		return "", "", errors.New("manifesto do módulo inválido (compile a app de novo)")
	}
	dir = filepath.Join(dataDirPath, "native", ent.Hash)
	for rel, nf := range ent.Files {
		if strings.Contains(rel, "..") || filepath.IsAbs(rel) || strings.ContainsAny(rel, `\:`) {
			return "", "", errors.New("manifesto do módulo inválido")
		}
		dst := filepath.Join(dir, filepath.FromSlash(rel))
		if got, herr := natHashFile(dst); herr == nil && got == nf.SHA256 {
			continue
		}
		data, rerr := nativeFS.ReadFile("native/" + name + "/" + rel)
		if rerr != nil {
			return "", "", fmt.Errorf("ficheiro %s em falta na app", rel)
		}
		sum := sha256.Sum256(data)
		if hex.EncodeToString(sum[:]) != nf.SHA256 {
			return "", "", fmt.Errorf("o ficheiro %s embutido na app não confere com o hash", rel)
		}
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return "", "", err
		}
		_ = os.Remove(dst)
		if err := os.WriteFile(dst, data, 0o755); err != nil {
			return "", "", fmt.Errorf("não consegui gravar %s: %v", rel, err)
		}
		if got, herr := natHashFile(dst); herr != nil || got != nf.SHA256 {
			return "", "", fmt.Errorf("o ficheiro %s extraído não confere com o hash", rel)
		}
	}
	return dir, filepath.Join(dir, filepath.FromSlash(ent.Exe)), nil
}

// ───────────────────────── arranque ─────────────────────────

func natOpen(w binder, sid, raw string) {
	var q struct {
		Key  string `json:"key"`
		Name string `json:"name"`
		Inst string `json:"inst"`
	}
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		natReplyErr(w, "", sid, "pedido inválido")
		return
	}
	if msg := natAuth(q.Key); msg != "" {
		natReplyErr(w, q.Inst, sid, msg)
		return
	}
	if !natNameRe.MatchString(q.Name) || !natHas(appCfg.Native, q.Name) {
		natReplyErr(w, q.Inst, sid, fmt.Sprintf(`AppBridge.native: o módulo «%s» não está declarado em "native" no app.json`, q.Name))
		return
	}
	natLoadManifest()
	ent, ok := natManifest[q.Name]
	if !ok {
		natReplyErr(w, q.Inst, sid, fmt.Sprintf("AppBridge.native: o módulo «%s» não vem nesta compilação (falta o binário para este sistema)", q.Name))
		return
	}
	if q.Inst == "" {
		natReplyErr(w, "", sid, "pedido inválido")
		return
	}

	natMu.Lock()
	if natShutting {
		natMu.Unlock()
		natReplyErr(w, q.Inst, sid, "AppBridge.native: a app está a fechar")
		return
	}
	if m := natMods[q.Name]; m != nil {
		// já corre (a página recarregou): passa a falar com a página nova
		delete(natByInst, m.inst)
		m.inst = q.Inst
		natByInst[q.Inst] = m
		natMu.Unlock()
		m.waitReady(w, sid)
		return
	}
	if len(natMods) >= natMaxModules {
		natMu.Unlock()
		natReplyErr(w, q.Inst, sid, "AppBridge.native: módulos a mais ao mesmo tempo")
		return
	}
	m := &natMod{name: q.Name, inst: q.Inst, w: w,
		calls: map[int64]string{}, jsCalls: map[string]int64{},
		readyCh: make(chan struct{}), exited: make(chan struct{}),
		wq: make(chan []byte, natWriteQueue), out: make(chan natItem, natOutQueue)}
	natMods[q.Name] = m
	natByInst[q.Inst] = m
	natMu.Unlock()

	if err := m.start(ent); err != nil {
		m.fail(err.Error())
		natReplyErr(w, q.Inst, sid, "AppBridge.native: "+err.Error())
		return
	}
	m.waitReady(w, sid)
}

func (m *natMod) start(ent natManifestEntry) error {
	dir, exe, err := natExtract(m.name, ent)
	if err != nil {
		return err
	}
	_ = dir
	work := filepath.Join(dataDirPath, "native-data", m.name)
	logDir := filepath.Join(dataDirPath, "native-logs")
	if err := os.MkdirAll(work, 0o755); err != nil {
		return err
	}
	if err := os.MkdirAll(logDir, 0o755); err != nil {
		return err
	}
	m.logPath = filepath.Join(logDir, m.name+".log")
	if st, e := os.Stat(m.logPath); e == nil && st.Size() > natLogMax {
		_ = os.Remove(m.logPath + ".old")
		_ = os.Rename(m.logPath, m.logPath+".old")
	}
	m.log, err = os.OpenFile(m.logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	fmt.Fprintf(m.log, "\n--- %s: arranque do módulo %s ---\n", time.Now().Format(time.RFC3339), m.name)

	cmd := exec.Command(exe)
	cmd.Dir = work
	cmd.Env = append(os.Environ(), "AB_NATIVE_PROTOCOL=1", "AB_APP_ID="+appCfg.ID, "AB_APP_DATA="+dataDirPath, "AB_MODULE_DIR="+filepath.Dir(exe))
	cmd.Stderr = m.log
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	outp, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	release, err := nativeStart(cmd)
	if err != nil {
		m.log.Close()
		return fmt.Errorf("não consegui arrancar o módulo: %v", err)
	}
	m.cmd, m.stdinW, m.release = cmd, in, release
	go m.pump()
	go m.writer()
	go m.reader(outp)
	return nil
}

func (m *natMod) waitReady(w binder, sid string) {
	select {
	case <-m.readyCh:
	case <-m.exited:
	case <-time.After(natReadyWait):
		m.mu.Lock()
		if m.exitMsg == "" {
			m.exitMsg = `o módulo não enviou {"event":"ready"} em 30 s`
		}
		m.mu.Unlock()
		m.kill()
		<-m.exited
	}
	m.mu.Lock()
	rerr, data := m.readyErr, m.readyData
	m.mu.Unlock()
	if rerr == "" {
		select {
		case <-m.readyCh:
		default:
			rerr = m.exitText("o módulo terminou antes de ficar pronto")
		}
	}
	if rerr != "" {
		natReplyErr(w, m.curInst(), sid, "AppBridge.native: "+rerr+m.logHint())
		return
	}
	if len(data) == 0 {
		data = json.RawMessage("null")
	}
	natEval(w, m.curInst(), []natItem{{"k": "r", "id": sid, "result": data}})
}

func (m *natMod) curInst() string {
	natMu.Lock()
	defer natMu.Unlock()
	return m.inst
}

func (m *natMod) logHint() string {
	if m.logPath == "" {
		return ""
	}
	return " (registo: " + m.logPath + ")"
}

func (m *natMod) exitText(def string) string {
	select {
	case <-m.exited:
		if m.exitMsg != "" {
			return m.exitMsg
		}
		return fmt.Sprintf("o módulo terminou (código %d)", m.exitCode)
	default:
		return def
	}
}

// ───────────────────────── leitura, escrita, saída ─────────────────────────

func (m *natMod) reader(outp io.Reader) {
	sc := bufio.NewScanner(outp)
	sc.Buffer(make([]byte, 64<<10), natMaxLine)
	for sc.Scan() {
		line := sc.Bytes()
		if len(strings.TrimSpace(string(line))) == 0 {
			continue
		}
		var msg struct {
			ID     *int64          `json:"id"`
			Result json.RawMessage `json:"result"`
			Error  json.RawMessage `json:"error"`
			Event  string          `json:"event"`
			Data   json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(line, &msg); err != nil {
			// texto solto no stdout: vai para o registo, não deita o módulo abaixo
			m.logLine("[stdout] " + truncate(string(line), 400))
			continue
		}
		switch {
		case msg.ID != nil:
			m.mu.Lock()
			sid, ok := m.calls[*msg.ID]
			if ok {
				delete(m.calls, *msg.ID)
				delete(m.jsCalls, sid)
			}
			m.mu.Unlock()
			if !ok {
				continue // cancelada ou desconhecida
			}
			it := natItem{"k": "r", "id": sid}
			if len(msg.Error) > 0 && string(msg.Error) != "null" {
				it["error"] = natErrObj(msg.Error)
			} else if len(msg.Result) > 0 {
				it["result"] = msg.Result
			} else {
				it["result"] = json.RawMessage("null")
			}
			m.out <- it
		case msg.Event == "ready":
			m.readyOnce.Do(func() {
				var d struct {
					Protocol int `json:"protocol"`
				}
				_ = json.Unmarshal(msg.Data, &d)
				m.mu.Lock()
				if d.Protocol != natProtocol {
					m.readyErr = fmt.Sprintf("o módulo usa o protocolo %d e a app só conhece o %d", d.Protocol, natProtocol)
				} else {
					m.readyData = msg.Data
				}
				bad := m.readyErr != ""
				m.mu.Unlock()
				close(m.readyCh)
				if bad {
					m.kill()
				}
			})
		case msg.Event != "":
			d := msg.Data
			if len(d) == 0 {
				d = json.RawMessage("null")
			}
			m.out <- natItem{"k": "e", "n": msg.Event, "d": d}
		default:
			m.logLine("[stdout] mensagem sem id nem event: " + truncate(string(line), 200))
		}
	}
	reason := ""
	if err := sc.Err(); err != nil {
		if errors.Is(err, bufio.ErrTooLong) {
			reason = "o módulo enviou uma linha com mais de 16 MB"
		} else {
			reason = err.Error()
		}
		m.kill()
	}
	m.finish(reason)
}

func natErrObj(raw json.RawMessage) any {
	var o map[string]any
	if json.Unmarshal(raw, &o) == nil && o != nil {
		if _, ok := o["message"].(string); !ok {
			o["message"] = string(raw)
		}
		return o
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return map[string]any{"message": s}
	}
	return map[string]any{"message": string(raw)}
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

func (m *natMod) logLine(s string) {
	if m.log != nil {
		fmt.Fprintln(m.log, s)
	}
}

// Depois de o stdout fechar: espera o processo (e mata-o se não sair), falha as chamadas pendentes e avisa a página.
func (m *natMod) finish(reason string) {
	done := make(chan error, 1)
	go func() { done <- m.cmd.Wait() }()
	var werr error
	select {
	case werr = <-done:
	case <-time.After(natStopWait):
		m.kill()
		werr = <-done
	}
	if m.release != nil {
		m.release() // apanha processos que o módulo tenha deixado para trás
	}
	code := 0
	if m.cmd.ProcessState != nil {
		code = m.cmd.ProcessState.ExitCode()
	} else if werr != nil {
		code = -1
	}
	m.mu.Lock()
	m.exitCode = code
	if reason != "" {
		m.exitMsg = reason
	}
	m.readyOnce.Do(func() {
		m.readyErr = m.exitTextLocked()
		close(m.readyCh)
	})
	pend := make([]string, 0, len(m.calls))
	for _, sid := range m.calls {
		pend = append(pend, sid)
	}
	m.calls = map[int64]string{}
	m.jsCalls = map[string]int64{}
	m.closing = true
	m.mu.Unlock()
	msg := reason
	if msg == "" {
		msg = fmt.Sprintf("o módulo terminou (código %d)", code)
	}
	for _, sid := range pend {
		m.out <- natItem{"k": "r", "id": sid, "error": map[string]any{"message": "AppBridge.native: " + msg + m.logHint()}}
	}
	m.out <- natItem{"k": "x", "code": code, "msg": reason}
	close(m.out)
	close(m.exited)
	if m.log != nil {
		fmt.Fprintf(m.log, "--- módulo %s terminou (código %d) ---\n", m.name, code)
		m.log.Close()
	}
	natMu.Lock()
	if natMods[m.name] == m {
		delete(natMods, m.name)
	}
	if natByInst[m.inst] == m {
		delete(natByInst, m.inst)
	}
	natMu.Unlock()
}

func (m *natMod) exitTextLocked() string {
	if m.exitMsg != "" {
		return m.exitMsg
	}
	return fmt.Sprintf("o módulo terminou (código %d)", m.exitCode)
}

// Falha de arranque antes de haver processo: limpa as tabelas.
func (m *natMod) fail(msg string) {
	natMu.Lock()
	if natMods[m.name] == m {
		delete(natMods, m.name)
	}
	if natByInst[m.inst] == m {
		delete(natByInst, m.inst)
	}
	natMu.Unlock()
	if m.log != nil {
		fmt.Fprintln(m.log, "erro: "+msg)
		m.log.Close()
	}
}

func (m *natMod) writer() {
	for {
		select {
		case b := <-m.wq:
			if _, err := m.stdinW.Write(b); err != nil {
				return // o módulo já não lê: o ciclo de leitura vê o fim e trata do resto
			}
		case <-m.exited:
			return
		}
	}
}

// Agrupa o que chega ao JS: o primeiro item sai logo e uma rajada junta-se num só Eval por "frame".
func (m *natMod) pump() {
	var last time.Time
	for it := range m.out {
		batch := []natItem{it}
		if d := natFlushEvery - time.Since(last); d > 0 {
			time.Sleep(d)
		}
		size := natSize(it)
		open := true
	drain:
		for len(batch) < natBatchMax && size < natBatchBytes {
			select {
			case x, ok := <-m.out:
				if !ok {
					open = false
					break drain
				}
				batch = append(batch, x)
				size += natSize(x)
			default:
				break drain
			}
		}
		natEval(m.w, m.curInst(), batch)
		last = time.Now()
		if !open {
			return
		}
	}
}

func natSize(it natItem) int {
	n := 64
	if d, ok := it["d"].(json.RawMessage); ok {
		n += len(d)
	}
	if r, ok := it["result"].(json.RawMessage); ok {
		n += len(r)
	}
	return n
}

func (m *natMod) kill() {
	if m.cmd != nil && m.cmd.Process != nil {
		_ = m.cmd.Process.Kill()
	}
}

// ───────────────────────── chamadas, cancelar, parar ─────────────────────────

func natLookup(inst string) *natMod {
	natMu.Lock()
	defer natMu.Unlock()
	return natByInst[inst]
}

func natCall(sid, raw string) string {
	var q struct {
		Key    string          `json:"key"`
		Inst   string          `json:"inst"`
		Method string          `json:"method"`
		Params json.RawMessage `json:"params"`
	}
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		return natErrJSON("pedido inválido")
	}
	if msg := natAuth(q.Key); msg != "" {
		return natErrJSON(msg)
	}
	m := natLookup(q.Inst)
	if m == nil {
		return natErrJSON("AppBridge.native: o módulo já terminou")
	}
	if q.Method == "" {
		return natErrJSON("AppBridge.native: falta o nome do método")
	}
	m.mu.Lock()
	if m.closing {
		m.mu.Unlock()
		return natErrJSON("AppBridge.native: o módulo já terminou")
	}
	if len(m.calls) >= natPendingMax {
		m.mu.Unlock()
		return natErrJSON("AppBridge.native: chamadas a mais à espera de resposta")
	}
	m.seq++
	id := m.seq
	m.calls[id] = sid
	m.jsCalls[sid] = id
	m.mu.Unlock()
	params := q.Params
	if len(params) == 0 || string(params) == "null" {
		params = json.RawMessage("{}")
	}
	line, err := json.Marshal(struct {
		ID     int64           `json:"id"`
		Method string          `json:"method"`
		Params json.RawMessage `json:"params"`
	}{id, q.Method, params})
	if err != nil {
		m.drop(sid)
		return natErrJSON("parâmetros inválidos")
	}
	if len(line) > natMaxLine {
		m.drop(sid)
		return natErrJSON("AppBridge.native: pedido acima de 16 MB")
	}
	select {
	case m.wq <- append(line, '\n'):
		return ""
	default:
		m.drop(sid)
		return natErrJSON("AppBridge.native: fila de envio cheia")
	}
}

func (m *natMod) drop(sid string) {
	m.mu.Lock()
	if id, ok := m.jsCalls[sid]; ok {
		delete(m.jsCalls, sid)
		delete(m.calls, id)
	}
	m.mu.Unlock()
}

// Cancelar: esquece a chamada (a resposta tardia é ignorada) e avisa o módulo com {"cancel":<id>}.
// O módulo pode ignorar este aviso; o SDK ignora-o por defeito.
func natCancel(sid, raw string) {
	var q struct {
		Key  string `json:"key"`
		Inst string `json:"inst"`
	}
	if json.Unmarshal([]byte(raw), &q) != nil || natAuth(q.Key) != "" {
		return
	}
	m := natLookup(q.Inst)
	if m == nil {
		return
	}
	m.mu.Lock()
	id, ok := m.jsCalls[sid]
	if ok {
		delete(m.jsCalls, sid)
		delete(m.calls, id)
	}
	closing := m.closing
	m.mu.Unlock()
	if ok && !closing {
		select {
		case m.wq <- []byte(fmt.Sprintf("{\"cancel\":%d}\n", id)):
		default:
		}
	}
}

func natStop(w binder, sid, raw string) {
	var q struct {
		Key  string `json:"key"`
		Inst string `json:"inst"`
	}
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		natReplyErr(w, "", sid, "pedido inválido")
		return
	}
	if msg := natAuth(q.Key); msg != "" {
		natReplyErr(w, q.Inst, sid, msg)
		return
	}
	m := natLookup(q.Inst)
	if m == nil {
		natEval(w, q.Inst, []natItem{{"k": "r", "id": sid, "result": json.RawMessage("null")}})
		return
	}
	m.shutdown(natStopWait)
	natEval(w, q.Inst, []natItem{{"k": "r", "id": sid, "result": json.RawMessage("null")}})
}

// Fecha o stdin (o módulo limpa e sai), espera até wait e termina o processo se ainda estiver vivo.
func (m *natMod) shutdown(wait time.Duration) {
	m.mu.Lock()
	m.closing = true
	m.mu.Unlock()
	if m.stdinW != nil {
		_ = m.stdinW.Close()
	}
	select {
	case <-m.exited:
	case <-time.After(wait):
		m.kill()
		select {
		case <-m.exited:
		case <-time.After(2 * time.Second):
		}
	}
}

// Ao fechar a app: pede a todos os módulos que saiam, em paralelo, e termina os que não saírem em 3 s.
func nativeShutdown() {
	natMu.Lock()
	natShutting = true
	list := make([]*natMod, 0, len(natMods))
	for _, m := range natMods {
		list = append(list, m)
	}
	natMu.Unlock()
	var wg sync.WaitGroup
	for _, m := range list {
		wg.Add(1)
		go func(m *natMod) {
			defer wg.Done()
			m.shutdown(natStopWait)
		}(m)
	}
	wg.Wait()
}
