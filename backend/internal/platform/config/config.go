// Package config reads and validates environment variables once at startup.
package config

import (
	"fmt"
	"os"
)

// Config holds process settings read from the environment.
type Config struct {
	Env         string // APP_ENV: dev | prod
	Port        string // PORT
	DatabaseURL string // DATABASE_URL, empty until a module needs the database
}

// Load reads and validates the environment.
func Load() (Config, error) {
	c := Config{
		Env:         getenv("APP_ENV", "dev"),
		Port:        getenv("PORT", "8080"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
	}
	if c.Env != "dev" && c.Env != "prod" {
		return Config{}, fmt.Errorf("APP_ENV must be dev or prod, got %q", c.Env)
	}
	return c, nil
}

// Addr returns the listen address.
func (c Config) Addr() string { return ":" + c.Port }

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
