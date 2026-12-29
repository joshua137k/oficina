// Package abnative: SDK em Go para módulos nativos do AppBuilder.
//
// Um módulo nativo é um programa que a app arranca escondido e com quem fala por stdin/stdout, um objeto JSON por linha.
// Este pacote trata do protocolo: tu só escreves os métodos.
//
//	s := abnative.New()
//	s.Handle("somar", func(c *abnative.Call) (any, error) {
//		var p struct{ A, B int }
//		if err := c.Params(&p); err != nil { return nil, err }
//		return p.A + p.B, nil
//	})
//	log.Fatal(s.Run())
//
// Regras: stdout é só para o protocolo (não uses fmt.Println); para registo usa stderr ou o log, que a app grava num
// ficheiro. Dados binários vão em base64. Cada linha tem no máximo 16 MB. Quando o stdin fecha, Run termina.
package abnative

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"sync"
	"time"
)

const (
	Protocol = 1
	MaxLine  = 16 << 20
)

// Error é um erro com código e dados extra; chega ao JavaScript como Error com .code e .data.
type Error struct {
	Message string `json:"message"`
	Code    string `json:"code,omitempty"`
	Data    any    `json:"data,omitempty"`
}

func (e *Error) Error() string { return e.Message }

// Errorf cria um *Error com código.
func Errorf(code, format string, a ...any) *Error {
	return &Error{Message: fmt.Sprintf(format, a...), Code: code}
}

// Call é um pedido da app. Ctx fica cancelado se a app cancelar a chamada (AbortSignal ou timeout) ou se o módulo fechar.
type Call struct {
	ID     int64
	Method string
	Ctx    context.Context
	raw    json.RawMessage
}

// Params descodifica os parâmetros para v.
func (c *Call) Params(v any) error {
	if len(c.raw) == 0 || string(c.raw) == "null" {
		return nil
	}
	return json.Unmarshal(c.raw, v)
}

type Handler func(c *Call) (any, error)

type Server struct {
	mu       sync.Mutex
	handlers map[string]Handler
	out      *bufio.Writer
	wmu      sync.Mutex
	cancels  map[int64]context.CancelFunc
	wg       sync.WaitGroup
}

func New() *Server {
	return &Server{handlers: map[string]Handler{}, out: bufio.NewWriterSize(os.Stdout, 64<<10), cancels: map[int64]context.CancelFunc{}}
}

// Handle regista um método. Cada pedido corre na sua goroutine: pode demorar sem bloquear os outros.
func (s *Server) Handle(method string, h Handler) {
	s.mu.Lock()
	s.handlers[method] = h
	s.mu.Unlock()
}

func (s *Server) write(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(b) > MaxLine {
		return fmt.Errorf("mensagem com mais de 16 MB")
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	s.out.Write(b)
	s.out.WriteByte('\n')
	return s.out.Flush()
}

// Emit envia um evento à app (AppBridge: m.on("nome", fn)). Eventos muito frequentes são agrupados pela app por frame.
func (s *Server) Emit(event string, data any) error {
	return s.write(map[string]any{"event": event, "data": data})
}

// Run envia "ready", atende pedidos até o stdin fechar e espera (até 2 s) pelos pedidos em curso.
func (s *Server) Run() error {
	if err := s.write(map[string]any{"event": "ready", "data": map[string]any{"protocol": Protocol}}); err != nil {
		return err
	}
	return s.serve(os.Stdin)
}

func (s *Server) serve(in io.Reader) error {
	rd := bufio.NewReaderSize(in, 64<<10)
	for {
		line, err := readLine(rd)
		if len(line) > 0 {
			s.dispatch(line)
		}
		if err != nil {
			break
		}
	}
	// stdin fechado: cancela o que está em curso e dá 2 s para limpar
	s.mu.Lock()
	for _, c := range s.cancels {
		c()
	}
	s.mu.Unlock()
	done := make(chan struct{})
	go func() { s.wg.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
	}
	return nil
}

func readLine(rd *bufio.Reader) ([]byte, error) {
	var buf []byte
	for {
		chunk, isPrefix, err := rd.ReadLine()
		buf = append(buf, chunk...)
		if len(buf) > MaxLine {
			return nil, fmt.Errorf("linha com mais de 16 MB")
		}
		if err != nil {
			return buf, err
		}
		if !isPrefix {
			return buf, nil
		}
	}
}

func (s *Server) dispatch(line []byte) {
	var req struct {
		ID     *int64          `json:"id"`
		Method string          `json:"method"`
		Params json.RawMessage `json:"params"`
		Cancel *int64          `json:"cancel"`
	}
	if json.Unmarshal(line, &req) != nil {
		return
	}
	if req.Cancel != nil {
		s.mu.Lock()
		if c := s.cancels[*req.Cancel]; c != nil {
			c()
		}
		s.mu.Unlock()
		return
	}
	if req.ID == nil {
		return
	}
	id := *req.ID
	s.mu.Lock()
	h := s.handlers[req.Method]
	ctx, cancel := context.WithCancel(context.Background())
	s.cancels[id] = cancel
	s.mu.Unlock()
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		defer func() {
			s.mu.Lock()
			delete(s.cancels, id)
			s.mu.Unlock()
			cancel()
		}()
		resp := map[string]any{"id": id}
		if h == nil {
			resp["error"] = &Error{Message: "método desconhecido: " + req.Method, Code: "method_not_found"}
		} else {
			res, err := s.safeCall(h, &Call{ID: id, Method: req.Method, Ctx: ctx, raw: req.Params})
			if err != nil {
				if e, ok := err.(*Error); ok {
					resp["error"] = e
				} else {
					resp["error"] = &Error{Message: err.Error()}
				}
			} else {
				resp["result"] = res
			}
		}
		if err := s.write(resp); err != nil {
			// resultado que não cabe ou não é JSON: responde com erro em vez de deixar a app à espera
			s.write(map[string]any{"id": id, "error": &Error{Message: "resposta inválida: " + err.Error()}})
		}
	}()
}

// Um pânico num método vira erro para a app, não deita o módulo abaixo.
func (s *Server) safeCall(h Handler, c *Call) (res any, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = &Error{Message: fmt.Sprint("falha interna: ", r), Code: "panic"}
		}
	}()
	return h(c)
}
