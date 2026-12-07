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
	if _, err := os.Stat(filepath.Join(abs, ".agents", "agents")); err != nil {
		log.Fatalf("%s has no .agents/agents: pass --root <repo>", abs)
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

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	mgr := newManager(ctx, abs, cfg, *noRun)
	if err := mgr.Load(); err != nil {
		log.Fatalf("projects: %v", err)
	}
	if !*noRun {
		if err := os.MkdirAll(mgr.Dir, 0o755); err != nil {
			log.Printf("cannot create the projects directory %s: %v", mgr.Dir, err)
		}
	} else if _, err := os.Stat(mgr.Dir); err != nil {
		log.Printf("projects directory %s does not exist", mgr.Dir)
	}
	if !*noRun {
		go mgr.Watch(ctx)
		if tg := newTelegramBotFromEnv(mgr); tg != nil {
			log.Println("telegram bot enabled")
			go tg.Run(ctx)
		}
	}
	srv := &http.Server{Addr: *addr, ReadHeaderTimeout: 10 * time.Second, Handler: (&Server{M: mgr, Token: token, Loopback: loop, NoRun: *noRun}).Handler()}
	go func() {
		<-ctx.Done()
		srv.Shutdown(context.Background())
	}()
	mode := "running agents"
	if *noRun {
		mode = "monitor only"
	}
	fmt.Printf("Sabit Hive: http://%s  (%s, %d projects in %s)\n", *addr, mode, len(mgr.list()), mgr.Dir)
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
