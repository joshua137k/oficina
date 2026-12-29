//go:build linux

package main

import (
	"os/exec"
	"runtime"
	"syscall"
)

// No Linux o módulo recebe SIGKILL quando a app morre (Pdeathsig). O Pdeathsig vale para a thread que criou o
// processo, não para o processo inteiro: por isso os módulos nascem sempre numa thread dedicada que nunca termina.
// O módulo fica num grupo próprio, para se matar também o que ele tenha arrancado quando o parar.

var natSpawn = make(chan func())

func init() {
	go func() {
		runtime.LockOSThread()
		for f := range natSpawn {
			f()
		}
	}()
}

func nativeStart(cmd *exec.Cmd) (func(), error) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL, Setpgid: true}
	var err error
	done := make(chan struct{})
	natSpawn <- func() {
		err = cmd.Start()
		close(done)
	}
	<-done
	if err != nil {
		return nil, err
	}
	pid := cmd.Process.Pid
	return func() { _ = syscall.Kill(-pid, syscall.SIGKILL) }, nil
}
