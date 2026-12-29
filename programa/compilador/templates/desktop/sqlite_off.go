//go:build !sqlite

package main

func sqlRun(name, q, paramsJSON string) string {
	return `{"error":"SQLite não incluído: acrescente \"sqlite\" às permissions no app.json"}`
}
