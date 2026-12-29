//go:build sqlite

package main

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"unicode/utf8"

	_ "modernc.org/sqlite"
)

var (
	dbNameRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,40}$`)
	dbMu     sync.Mutex
	dbs      = map[string]*sql.DB{}
)

func sqlErr(err error) string {
	b, _ := json.Marshal(map[string]string{"error": err.Error()})
	return string(b)
}

func openDB(name string) (*sql.DB, error) {
	if d, ok := dbs[name]; ok {
		return d, nil
	}
	dir := filepath.Join(dataDirPath, "db")
	if err := mkdirAll(dir); err != nil {
		return nil, err
	}
	d, err := sql.Open("sqlite", filepath.Join(dir, "ab_"+name+".db")+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		return nil, err
	}
	d.SetMaxOpenConns(1)
	dbs[name] = d
	return d, nil
}

// sqlRun: mesmo contrato do Android — {rows:[...]} | {changes,lastId} | {error}.
func sqlRun(name, q, paramsJSON string) string {
	dbMu.Lock()
	defer dbMu.Unlock()
	if !dbNameRe.MatchString(name) {
		return sqlErr(errString("nome de base de dados inválido"))
	}
	d, err := openDB(name)
	if err != nil {
		return sqlErr(err)
	}
	var params []any
	if paramsJSON != "" {
		dec := json.NewDecoder(strings.NewReader(paramsJSON))
		dec.UseNumber()
		var raw []any
		if err := dec.Decode(&raw); err != nil {
			return sqlErr(err)
		}
		for _, v := range raw {
			if n, ok := v.(json.Number); ok {
				if i, err := n.Int64(); err == nil {
					v = i
				} else if f, err := n.Float64(); err == nil {
					v = f
				}
			}
			params = append(params, v)
		}
	}
	head := strings.ToUpper(strings.TrimSpace(q))
	if strings.HasPrefix(head, "SELECT") || strings.HasPrefix(head, "PRAGMA") || strings.HasPrefix(head, "WITH") {
		rs, err := d.Query(q, params...)
		if err != nil {
			return sqlErr(err)
		}
		defer rs.Close()
		cols, _ := rs.Columns()
		out := []map[string]any{}
		for rs.Next() {
			vals := make([]any, len(cols))
			ptrs := make([]any, len(cols))
			for i := range vals {
				ptrs[i] = &vals[i]
			}
			if err := rs.Scan(ptrs...); err != nil {
				return sqlErr(err)
			}
			row := map[string]any{}
			for i, c := range cols {
				if b, ok := vals[i].([]byte); ok {
					if utf8.Valid(b) {
						row[c] = string(b)
					} else {
						row[c] = base64.StdEncoding.EncodeToString(b)
					}
				} else {
					row[c] = vals[i]
				}
			}
			out = append(out, row)
		}
		if err := rs.Err(); err != nil {
			return sqlErr(err)
		}
		b, _ := json.Marshal(map[string]any{"rows": out})
		return string(b)
	}
	res, err := d.Exec(q, params...)
	if err != nil {
		return sqlErr(err)
	}
	n, _ := res.RowsAffected()
	id, _ := res.LastInsertId()
	b, _ := json.Marshal(map[string]any{"changes": n, "lastId": id})
	return string(b)
}
