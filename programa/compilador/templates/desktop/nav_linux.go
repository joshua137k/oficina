//go:build linux

package main

import "C"

// Chamada pelo C de main_linux.go. Está à parte porque um ficheiro com //export não pode ter funções em C.
//
//export abDivertNav
func abDivertNav(uri *C.char) C.int {
	if divertNav(C.GoString(uri)) {
		return 1
	}
	return 0
}
