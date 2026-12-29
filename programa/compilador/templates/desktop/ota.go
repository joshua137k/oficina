package main

import (
	"archive/zip"
	"bytes"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type otaManifest struct {
	ID          string `json:"id"`
	Version     string `json:"version"`
	Bundle      string `json:"bundle"`
	TS          int64  `json:"ts"`
	MinShellAPI int    `json:"min_shell_api"`
	URL         string `json:"url"`
	Sig         string `json:"sig"`
}

type otaState struct {
	Bundle      string `json:"bundle"`
	TS          int64  `json:"ts"`
	ShellBundle string `json:"shell_bundle"`
}

// Ota gere o bundle de atualização descarregado em <dados>/ota/www.
type Ota struct {
	cfg  Config
	root string
	mu   sync.RWMutex
}

func newOta(cfg Config, dataDir string) *Ota {
	return &Ota{cfg: cfg, root: filepath.Join(dataDir, "ota")}
}

func (o *Ota) state() *otaState {
	b, err := os.ReadFile(filepath.Join(o.root, "current.json"))
	if err != nil {
		return nil
	}
	var s otaState
	if json.Unmarshal(b, &s) != nil {
		return nil
	}
	return &s
}

// Active devolve a pasta www do bundle OTA, se válido para esta versão da shell.
func (o *Ota) Active() (string, bool) {
	if !o.cfg.OTA {
		return "", false
	}
	o.mu.RLock()
	defer o.mu.RUnlock()
	s := o.state()
	if s == nil || s.ShellBundle != o.cfg.BundleID {
		return "", false
	}
	www := filepath.Join(o.root, "www")
	if _, err := os.Stat(filepath.Join(www, "index.html")); err != nil {
		return "", false
	}
	return www, true
}

func httpsOrLocal(u *url.URL) bool {
	if u.Scheme == "https" {
		return true
	}
	h := u.Hostname()
	return u.Scheme == "http" && (h == "localhost" || h == "127.0.0.1")
}

func fetch(u string, max int64) ([]byte, error) {
	pu, err := url.Parse(u)
	if err != nil || !httpsOrLocal(pu) {
		return nil, fmt.Errorf("url não permitido: %s", u)
	}
	c := &http.Client{Timeout: 60 * time.Second}
	r, err := c.Get(u)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return nil, fmt.Errorf("%s: %s", u, r.Status)
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, max+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > max {
		return nil, fmt.Errorf("resposta demasiado grande")
	}
	return b, nil
}

func (o *Ota) verify(m *otaManifest) error {
	der, err := base64.StdEncoding.DecodeString(o.cfg.UpdatePubkey)
	if err != nil {
		return err
	}
	pk, err := x509.ParsePKIXPublicKey(der)
	if err != nil {
		return err
	}
	rk, ok := pk.(*rsa.PublicKey)
	if !ok {
		return fmt.Errorf("chave pública não é RSA")
	}
	sig, err := base64.StdEncoding.DecodeString(m.Sig)
	if err != nil {
		return err
	}
	msg := fmt.Sprintf("%s\n%s\n%s\n%d\n%d", m.ID, m.Bundle, m.Version, m.MinShellAPI, m.TS)
	h := sha256.Sum256([]byte(msg))
	return rsa.VerifyPKCS1v15(rk, crypto.SHA256, h[:], sig)
}

// Check procura e instala uma atualização. Devolve true se há bundle novo pronto.
func (o *Ota) Check() (bool, error) {
	if !o.cfg.OTA || o.cfg.UpdateURL == "" {
		return false, nil
	}
	base, err := url.Parse(o.cfg.UpdateURL)
	if err != nil {
		return false, err
	}
	raw, err := fetch(base.ResolveReference(&url.URL{Path: "manifest.json"}).String(), 64<<10)
	if err != nil {
		return false, err
	}
	var m otaManifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return false, err
	}
	if m.ID != o.cfg.ID {
		return false, fmt.Errorf("manifest de outra app")
	}
	if err := o.verify(&m); err != nil {
		return false, fmt.Errorf("assinatura inválida: %v", err)
	}
	if m.MinShellAPI > o.cfg.ShellAPI {
		return false, fmt.Errorf("a atualização precisa de uma versão nova da app (shell_api %d)", m.MinShellAPI)
	}
	activeBundle, activeTS := o.cfg.BundleID, o.cfg.BundleTS
	if _, ok := o.Active(); ok {
		s := o.state()
		activeBundle, activeTS = s.Bundle, s.TS
	}
	if m.Bundle == activeBundle || m.TS <= activeTS {
		return false, nil
	}
	zipURL := base.ResolveReference(&url.URL{Path: m.URL}).String()
	data, err := fetch(zipURL, 200<<20)
	if err != nil {
		return false, err
	}
	sum := sha256.Sum256(data)
	if hex.EncodeToString(sum[:]) != m.Bundle {
		return false, fmt.Errorf("hash do bundle não bate")
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return false, err
	}
	tmp := filepath.Join(o.root, fmt.Sprintf("tmp-%d", time.Now().UnixNano()))
	if err := os.MkdirAll(tmp, 0o755); err != nil {
		return false, err
	}
	defer os.RemoveAll(tmp)
	for _, f := range zr.File {
		dst := filepath.Join(tmp, filepath.FromSlash(f.Name))
		if !strings.HasPrefix(dst, tmp+string(os.PathSeparator)) {
			return false, fmt.Errorf("caminho inválido no zip: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return false, err
		}
		rc, err := f.Open()
		if err != nil {
			return false, err
		}
		out, err := os.Create(dst)
		if err != nil {
			rc.Close()
			return false, err
		}
		_, err = io.Copy(out, rc)
		rc.Close()
		out.Close()
		if err != nil {
			return false, err
		}
	}
	if _, err := os.Stat(filepath.Join(tmp, "index.html")); err != nil {
		return false, fmt.Errorf("bundle sem index.html")
	}

	o.mu.Lock()
	defer o.mu.Unlock()
	www, old := filepath.Join(o.root, "www"), filepath.Join(o.root, "www.old")
	os.RemoveAll(old)
	_ = os.Rename(www, old)
	if err := os.Rename(tmp, www); err != nil {
		_ = os.Rename(old, www)
		return false, err
	}
	st, _ := json.Marshal(otaState{Bundle: m.Bundle, TS: m.TS, ShellBundle: o.cfg.BundleID})
	if err := os.WriteFile(filepath.Join(o.root, "current.json"), st, 0o644); err != nil {
		return false, err
	}
	os.RemoveAll(old)
	return true, nil
}
