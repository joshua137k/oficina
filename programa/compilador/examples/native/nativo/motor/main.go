// Módulo nativo de exemplo (Go). A app chama estes métodos com AppBridge.native("motor").
package main

import (
	"log"
	"os"
	"runtime"
	"time"

	"motor/abnative"
)

func main() {
	log.SetOutput(os.Stderr) // o stdout é só do protocolo; o stderr vai para o registo da app
	s := abnative.New()

	// somar: um pedido simples, com erro de validação
	s.Handle("somar", func(c *abnative.Call) (any, error) {
		var p struct{ A, B float64 }
		if err := c.Params(&p); err != nil {
			return nil, abnative.Errorf("params", "parâmetros inválidos: %v", err)
		}
		return p.A + p.B, nil
	})

	// sistema: o que um módulo nativo vê e a app não
	s.Handle("sistema", func(c *abnative.Call) (any, error) {
		host, _ := os.Hostname()
		exe, _ := os.Executable()
		return map[string]any{"os": runtime.GOOS, "arch": runtime.GOARCH, "pid": os.Getpid(), "host": host, "exe": exe}, nil
	})

	// contar: demora e manda eventos de progresso; para se a app cancelar (AbortSignal ou timeout)
	s.Handle("contar", func(c *abnative.Call) (any, error) {
		var p struct {
			Ate     int `json:"ate"`
			PassoMs int `json:"passoMs"`
		}
		if err := c.Params(&p); err != nil {
			return nil, err
		}
		if p.Ate <= 0 {
			p.Ate = 10
		}
		if p.PassoMs <= 0 {
			p.PassoMs = 100
		}
		for i := 1; i <= p.Ate; i++ {
			select {
			case <-c.Ctx.Done():
				return nil, abnative.Errorf("cancelado", "cancelado em %d", i)
			case <-time.After(time.Duration(p.PassoMs) * time.Millisecond):
			}
			s.Emit("progresso", map[string]any{"feito": i, "total": p.Ate})
		}
		return map[string]any{"contou": p.Ate}, nil
	})

	// falhar: devolve um erro com código
	s.Handle("falhar", func(c *abnative.Call) (any, error) {
		return nil, abnative.Errorf("exemplo", "falha de propósito")
	})

	// rajada: muitos eventos seguidos (a app agrupa-os por frame)
	s.Handle("rajada", func(c *abnative.Call) (any, error) {
		for i := 0; i < 5000; i++ {
			s.Emit("tick", i)
		}
		return 5000, nil
	})

	// abortar: o módulo morre (para testar onExit; a app continua a funcionar)
	s.Handle("abortar", func(c *abnative.Call) (any, error) {
		go func() { time.Sleep(50 * time.Millisecond); os.Exit(3) }()
		return "a sair", nil
	})

	log.Println("motor pronto")
	if err := s.Run(); err != nil {
		log.Fatal(err)
	}
}
