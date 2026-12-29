package main

// Pasta de dados da app: <base>/<id>, por exemplo %LOCALAPPDATA%\pt.exemplo.minhaapp.
//
// Até 25/12/2026 a pasta tinha o nome da app: mudar o nome fazia "desaparecer" os dados, e duas apps com o mesmo
// nome partilhavam-nos. Na primeira abertura os dados antigos são COPIADOS para a pasta nova. A cópia faz-se numa
// pasta provisória, que só ganha o nome final quando está completa: uma falha a meio não estraga nada, a app usa
// a pasta antiga e volta a tentar na abertura seguinte. A pasta antiga nunca é apagada nem alterada.

import (
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

func dataBase() string {
	var base string
	if runtime.GOOS == "windows" {
		base = os.Getenv("LOCALAPPDATA")
	} else {
		base = os.Getenv("XDG_DATA_HOME")
		if base == "" {
			if h, err := os.UserHomeDir(); err == nil {
				base = filepath.Join(h, ".local", "share")
			}
		}
	}
	if base == "" {
		base = os.TempDir()
	}
	return base
}

const portTries = 50

// Porta local da app: deriva do ID, para a origem (e logo o localStorage) ser estável entre execuções.
func basePort(id string) int {
	h := fnv.New32a()
	h.Write([]byte(id))
	return 20000 + int(h.Sum32()%20000)
}

// openDataDir devolve a pasta de dados desta execução, já com os dados antigos lá dentro.
// ok = false: a app já está aberta (essa janela veio para a frente) e este processo deve sair.
func openDataDir(cfg Config, base string, claim func(name string) bool) (dir string, ok bool) {
	dir = filepath.Join(base, safeName(cfg.ID))
	if old := findOldData(cfg, base, dir); old != "" {
		// Uma versão antiga ainda aberta está a escrever na pasta antiga: não se copia por baixo dela.
		if cfg.OneInstance() && !claim(instanceName(cfg, old)) {
			return "", false
		}
		if err := migrateData(old, dir); err != nil {
			fmt.Fprintln(os.Stderr, "dados: fico na pasta antiga,", err)
			return old, true
		}
	}
	if cfg.OneInstance() && !claim(instanceName(cfg, dir)) {
		return "", false
	}
	return dir, true
}

func emptyOrMissing(dir string) bool {
	l, err := os.ReadDir(dir)
	return errors.Is(err, fs.ErrNotExist) || (err == nil && len(l) == 0)
}

// Pasta com os dados desta app numa versão que ainda usava o nome; "" se não há nada para trazer.
func findOldData(cfg Config, base, dir string) string {
	if !emptyOrMissing(dir) {
		return ""
	}
	for _, name := range append([]string{cfg.Name}, cfg.PreviousNames...) {
		old := filepath.Join(base, safeName(name))
		if strings.EqualFold(old, dir) || !looksLikeAppData(old) {
			continue
		}
		if mine, others := dataOwners(old, cfg.ID); others && !mine {
			fmt.Fprintln(os.Stderr, "dados:", old, "é de outra app com o mesmo nome, não a copio")
			continue
		}
		return old
	}
	return ""
}

// Pode haver no mesmo sítio uma pasta com o mesmo nome de um programa que nada tem com isto.
func looksLikeAppData(dir string) bool {
	for _, n := range []string{"WebViewData", "window.json", "db", "files", "secure.bin", "webkitgtk", "ota"} {
		if _, err := os.Stat(filepath.Join(dir, n)); err == nil {
			return true
		}
	}
	return false
}

var localOriginRe = regexp.MustCompile(`127\.0\.0\.1[:_](\d{5})(?:\D|$)`)

// De quem são os dados: os ficheiros do WebView guardam o endereço da página, e a porta dele vem do ID da app.
// mine = há sinais desta app; others = há sinais de outra. Os dois falsos = não deu para saber.
func dataOwners(dir, id string) (mine, others bool) {
	base := basePort(id)
	check := func(b []byte) {
		for _, m := range localOriginRe.FindAllSubmatch(b, -1) {
			p, _ := strconv.Atoi(string(m[1]))
			if p >= base && p < base+portTries {
				mine = true
			} else if p >= 20000 && p < 40000+portTries {
				others = true
			}
		}
	}
	read := int64(0)
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if mine || read > 256<<20 {
			return fs.SkipAll
		}
		rel, _ := filepath.Rel(dir, p)
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			// o que a própria app guardou não serve de prova
			if isCacheDir(rel) || rel == "db" || rel == "files" || rel == "ota" || strings.HasPrefix(rel, "native") {
				return fs.SkipDir
			}
			check([]byte(d.Name()))
			return nil
		}
		check([]byte(d.Name()))
		if st, err := d.Info(); err == nil && st.Mode().IsRegular() && st.Size() <= 32<<20 {
			if b, err := os.ReadFile(p); err == nil {
				read += int64(len(b))
				check(b)
			}
		}
		return nil
	})
	return
}

// Caches que o WebView refaz sozinho: não vale a pena copiá-las. (O CacheStorage não está aqui: são dados da app.)
func isCacheDir(rel string) bool {
	if runtime.GOOS != "windows" {
		return rel == "cache"
	}
	switch rel {
	case "WebViewData/EBWebView/Default/Cache", "WebViewData/EBWebView/Default/Code Cache", "WebViewData/EBWebView/Default/GPUCache",
		"WebViewData/EBWebView/ShaderCache", "WebViewData/EBWebView/GrShaderCache", "WebViewData/EBWebView/GraphiteDawnCache":
		return true
	}
	return false
}

func migrateData(old, dir string) error {
	base, tag := filepath.Dir(dir), filepath.Base(dir)+".migrar-"
	// restos de uma migração interrompida (falha de energia): são cópias nossas, incompletas
	if l, err := os.ReadDir(base); err == nil {
		for _, d := range l {
			if st, err := d.Info(); err == nil && d.IsDir() && strings.HasPrefix(d.Name(), tag) && time.Since(st.ModTime()) > 24*time.Hour {
				_ = os.RemoveAll(filepath.Join(base, d.Name()))
			}
		}
	}
	tmp, err := os.MkdirTemp(base, tag+"*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp) // depois do Rename já não existe
	if err := copyTree(old, tmp); err != nil {
		return err
	}
	note, _ := json.Marshal(map[string]string{"de": old, "em": time.Now().Format(time.RFC3339)})
	if err := os.WriteFile(filepath.Join(tmp, "migrado.json"), note, 0o600); err != nil {
		return err
	}
	for i := 0; ; i++ {
		_ = os.Remove(dir) // só sai se estiver vazia
		if err = os.Rename(tmp, dir); err == nil {
			return nil
		}
		if !emptyOrMissing(dir) {
			return nil // outra cópia da app, aberta ao mesmo tempo, acabou primeiro
		}
		if i == 30 {
			return err
		}
		time.Sleep(100 * time.Millisecond) // o antivírus pode ter um ficheiro aberto por instantes
	}
}

// Copia tudo ou devolve erro. Os ficheiros vão ao disco (Sync) antes de a pasta ganhar o nome final.
func copyTree(src, dst string) error {
	return filepath.WalkDir(src, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, p)
		if err != nil || rel == "." {
			return err
		}
		to := filepath.Join(dst, rel)
		st, err := d.Info()
		if err != nil {
			return err
		}
		switch {
		case d.IsDir():
			if isCacheDir(filepath.ToSlash(rel)) {
				return fs.SkipDir
			}
			return os.MkdirAll(to, st.Mode().Perm()|0o700)
		case st.Mode()&fs.ModeSymlink != 0:
			target, err := os.Readlink(p)
			if err != nil {
				return err
			}
			return os.Symlink(target, to)
		case !st.Mode().IsRegular():
			return nil // sockets e afins: não são dados
		}
		return copyFile(p, to, st)
	})
}

func copyFile(from, to string, st fs.FileInfo) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, st.Mode().Perm()|0o600)
	if err != nil {
		return err
	}
	n, err := io.Copy(out, in)
	if err == nil && n != st.Size() {
		err = fmt.Errorf("%s mudou durante a cópia", from)
	}
	if err == nil {
		err = out.Sync()
	}
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	return os.Chtimes(to, st.ModTime(), st.ModTime())
}
