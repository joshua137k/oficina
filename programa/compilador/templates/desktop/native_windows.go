//go:build windows

package main

import (
	"errors"
	"fmt"
	"os/exec"
	"syscall"
	"unsafe"
)

// Cada módulo nativo corre dentro de um Job Object com KILL_ON_JOB_CLOSE, sem janela de consola.
// Se a app terminar de qualquer maneira (também no Gestor de Tarefas), o Windows fecha o job e mata o módulo
// e tudo o que ele tenha arrancado.

var (
	natKernel32     = syscall.NewLazyDLL("kernel32.dll")
	natNtdll        = syscall.NewLazyDLL("ntdll.dll")
	natCreateJob    = natKernel32.NewProc("CreateJobObjectW")
	natSetJobInfo   = natKernel32.NewProc("SetInformationJobObject")
	natAssignJob    = natKernel32.NewProc("AssignProcessToJobObject")
	natOpenProcess  = natKernel32.NewProc("OpenProcess")
	natCloseHandle  = natKernel32.NewProc("CloseHandle")
	natTerminateJob = natKernel32.NewProc("TerminateJobObject")
	natNtResumeProc = natNtdll.NewProc("NtResumeProcess")
)

const (
	natCreateNoWindow       = 0x08000000
	natCreateSuspended      = 0x00000004
	natJobKillOnClose       = 0x00002000
	natJobExtendedLimitInfo = 9
	natProcSetQuota         = 0x0100
	natProcTerminate        = 0x0001
	natProcSuspendResume    = 0x0800
)

type natJobBasic struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type natIoCounters struct {
	ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes uint64
}

type natJobExtended struct {
	Basic                 natJobBasic
	Io                    natIoCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

// o tamanho tem de ser o da estrutura do Windows (x64): 144 bytes
var _ [144 - unsafe.Sizeof(natJobExtended{})]byte
var _ [unsafe.Sizeof(natJobExtended{}) - 144]byte

// nativeStart arranca o processo sem consola, suspenso, mete-o no job e só depois o deixa correr
// (assim nenhum processo filho escapa ao job). Devolve a função que fecha o job e mata o que sobrar.
func nativeStart(cmd *exec.Cmd) (func(), error) {
	job, _, e := natCreateJob.Call(0, 0)
	if job == 0 {
		return nil, fmt.Errorf("CreateJobObject: %v", e)
	}
	info := natJobExtended{}
	info.Basic.LimitFlags = natJobKillOnClose
	if r, _, e := natSetJobInfo.Call(job, natJobExtendedLimitInfo, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info)); r == 0 {
		natCloseHandle.Call(job)
		return nil, fmt.Errorf("SetInformationJobObject: %v", e)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: natCreateNoWindow | natCreateSuspended}
	if err := cmd.Start(); err != nil {
		natCloseHandle.Call(job)
		return nil, err
	}
	ph, _, e := natOpenProcess.Call(natProcSetQuota|natProcTerminate|natProcSuspendResume, 0, uintptr(cmd.Process.Pid))
	if ph == 0 {
		_ = cmd.Process.Kill()
		natCloseHandle.Call(job)
		return nil, fmt.Errorf("OpenProcess: %v", e)
	}
	defer natCloseHandle.Call(ph)
	if r, _, e := natAssignJob.Call(job, ph); r == 0 {
		_ = cmd.Process.Kill()
		natCloseHandle.Call(job)
		return nil, errors.New("AssignProcessToJobObject: " + e.Error())
	}
	if r, _, _ := natNtResumeProc.Call(ph); r != 0 {
		_ = cmd.Process.Kill()
		natCloseHandle.Call(job)
		return nil, fmt.Errorf("NtResumeProcess: estado 0x%x", r)
	}
	return func() {
		natTerminateJob.Call(job, 0)
		natCloseHandle.Call(job)
	}, nil
}
