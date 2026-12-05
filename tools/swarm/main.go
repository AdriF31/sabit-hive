// Command swarm runs the agent team's scheduler and serves the monitoring UI.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

func main() {
	root := flag.String("root", ".", "repository root")
	addr := flag.String("addr", "127.0.0.1:7777", "listen address")
	noRun := flag.Bool("no-run", false, "monitor only: serve the UI, start no agents")
	flag.Parse()

	abs, err := filepath.Abs(*root)
	if err != nil {
		log.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(abs, ".kiro", "agents")); err != nil {
		log.Fatalf("%s has no .kiro/agents: pass --root <repo>", abs)
	}
	cfg, err := loadConfig(abs)
	if err != nil {
		log.Fatalf("swarm.config.json: %v", err)
	}
	host, _, err := net.SplitHostPort(*addr)
	if err != nil {
		log.Fatalf("--addr: %v", err)
	}
	loop := isLoopbackHost(host)
	token := os.Getenv("SWARM_TOKEN")
	if !loop && token == "" {
		log.Fatal("refusing to listen on a non-loopback address without SWARM_TOKEN set")
	}

	hub, err := newHub(abs)
	if err != nil {
		log.Fatal(err)
	}
	sched := newSched(abs, cfg, hub, newKiroRunner(abs))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if !*noRun {
		go sched.Loop(ctx)
	}
	srv := &http.Server{Addr: *addr, ReadHeaderTimeout: 10 * time.Second, Handler: (&Server{S: sched, Token: token, Loopback: loop, NoRun: *noRun}).Handler()}
	go func() {
		<-ctx.Done()
		srv.Shutdown(context.Background())
	}()
	mode := "running agents"
	if *noRun {
		mode = "monitor only"
	}
	fmt.Printf("Sabit Hive: http://%s  (%s, autonomy=%s, parallel=%d)\n", *addr, mode, cfg.Autonomy, cfg.Parallel)
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
