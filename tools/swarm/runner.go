package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"time"
)

type RunSpec struct {
	Agent string
	Item  string
	Mode  string
	Task  string
}

type RunResult struct {
	OK      bool
	Credits float64
	Final   string
	Err     string
}

// Runner starts one headless kiro-cli process per run.
type Runner interface {
	Run(ctx context.Context, runID string, spec RunSpec, emit func(Event)) RunResult
}

type KiroRunner struct {
	Bin  string
	Root string
}

func kiroBin() string {
	if bin := os.Getenv("SWARM_KIRO_BIN"); bin != "" {
		return bin
	}
	return "kiro-cli"
}

func newKiroRunner(root string) *KiroRunner {
	return &KiroRunner{Bin: kiroBin(), Root: root}
}

// KiroStatus says whether the installed kiro-cli can run the agents.
type KiroStatus struct {
	OK      bool   `json:"ok"`
	Version string `json:"version"`
	Message string `json:"message,omitempty"`
}

// checkKiro runs the binary's --version and chat --help. The runner needs the flags
// --output-format and --trust-workspace, which older versions (2.x) do not have.
func checkKiro(bin string) KiroStatus {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	vb, _ := exec.CommandContext(ctx, bin, "--version").Output()
	st := KiroStatus{Version: strings.TrimSpace(string(vb))}
	help, err := exec.CommandContext(ctx, bin, "chat", "--help").CombinedOutput()
	if err != nil && len(help) == 0 {
		st.Message = fmt.Sprintf("cannot run %s: %v. Install Kiro CLI and log in with kiro-cli login", bin, err)
		return st
	}
	var missing []string
	for _, f := range []string{"--output-format", "--trust-workspace"} {
		if !strings.Contains(string(help), f) {
			missing = append(missing, f)
		}
	}
	if len(missing) > 0 {
		v := firstNonEmpty(st.Version, bin)
		st.Message = fmt.Sprintf("%s does not support %s, which Sabit Hive needs (Kiro CLI 3.x). Update it with: kiro-cli update. Agents resume by themselves once it is updated", v, strings.Join(missing, " and "))
		return st
	}
	st.OK = true
	return st
}

func (k *KiroRunner) Run(ctx context.Context, runID string, spec RunSpec, emit func(Event)) RunResult {
	cmd := exec.CommandContext(ctx, k.Bin, "chat", "--agent", spec.Agent,
		"--output-format", "stream-json", "--trust-workspace", spec.Task)
	cmd.Dir = k.Root
	cmd.Env = append(os.Environ(), "NO_COLOR=1")
	killTree(cmd)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return RunResult{Err: err.Error()}
	}
	var stderr strings.Builder
	cmd.Stderr = &limitedWriter{w: &stderr, max: 4000}
	if err := cmd.Start(); err != nil {
		return RunResult{Err: err.Error()}
	}
	base := Event{Run: runID, Agent: spec.Agent, Item: spec.Item}
	res := parseStream(stdout, base, emit)
	werr := cmd.Wait()
	if ctx.Err() != nil {
		res.OK = false
		res.Err = "run timed out or was cancelled"
	} else if werr != nil {
		res.OK = false
		// What the process said on stderr is the real reason; "stream ended" only describes the symptom.
		if detail := strings.TrimSpace(lastLines(stderr.String(), 6)); detail != "" {
			res.Err = fmt.Sprintf("%v: %s", werr, detail)
		} else if res.Err == "" {
			res.Err = werr.Error()
		}
	}
	return res
}

type limitedWriter struct {
	w   *strings.Builder
	max int
}

func (l *limitedWriter) Write(p []byte) (int, error) {
	if l.w.Len() < l.max {
		l.w.Write(p)
	}
	return len(p), nil
}

func lastLines(s string, n int) string {
	ls := strings.Split(strings.TrimSpace(s), "\n")
	if len(ls) > n {
		ls = ls[len(ls)-n:]
	}
	return strings.Join(ls, "\n")
}

func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

type streamLine struct {
	Type string          `json:"type"`
	Data json.RawMessage `json:"data"`
}

type updateData struct {
	Update struct {
		Kind       string `json:"sessionUpdate"`
		ToolCallID string `json:"toolCallId"`
		Title      string `json:"title"`
		ToolKind   string `json:"kind"`
		Status     string `json:"status"`
		RawInput   struct {
			Command string `json:"command"`
			Path    string `json:"path"`
			Desc    string `json:"description"`
		} `json:"rawInput"`
		Content json.RawMessage `json:"content"`
	} `json:"update"`
}

type metaData struct {
	Metering []struct {
		Value float64 `json:"value"`
	} `json:"meteringUsage"`
}

type finishData struct {
	Status    string `json:"status"`
	FinalText string `json:"finalText"`
}

// toolText pulls text out of a tool_call_update content array.
func toolText(raw json.RawMessage) string {
	var arr []struct {
		Content struct {
			Text string `json:"text"`
		} `json:"content"`
	}
	if json.Unmarshal(raw, &arr) != nil {
		return ""
	}
	var sb strings.Builder
	for _, a := range arr {
		sb.WriteString(a.Content.Text)
	}
	return sb.String()
}

// parseStream turns kiro-cli's stream-json output into normalized events.
// Noise (config, commands, session info, thoughts) is dropped.
func parseStream(r io.Reader, base Event, emit func(Event)) RunResult {
	br := bufio.NewReaderSize(r, 1<<20)
	var msg strings.Builder
	var res RunResult
	flush := func() {
		if t := strings.TrimSpace(msg.String()); t != "" {
			e := base
			e.Kind, e.Text = "message", t
			emit(e)
		}
		msg.Reset()
	}
	finished := false
	for {
		line, err := br.ReadBytes('\n')
		if len(line) > 0 {
			var sl streamLine
			if json.Unmarshal(line, &sl) == nil {
				switch sl.Type {
				case "sessionUpdate":
					var u updateData
					if json.Unmarshal(sl.Data, &u) != nil {
						break
					}
					up := u.Update
					switch up.Kind {
					case "agent_message_chunk":
						var c struct {
							Update struct {
								Content struct {
									Text string `json:"text"`
								} `json:"content"`
							} `json:"update"`
						}
						if json.Unmarshal(sl.Data, &c) == nil {
							msg.WriteString(c.Update.Content.Text)
						}
					case "tool_call":
						flush()
						e := base
						e.Kind, e.Text, e.Status = "tool", up.Title, up.ToolKind
						e.Detail = clip(firstNonEmpty(up.RawInput.Command, up.RawInput.Path, up.RawInput.Desc), 400)
						e.From = up.ToolCallID
						emit(e)
					case "tool_call_update":
						if up.Status == "completed" || up.Status == "failed" {
							e := base
							e.Kind, e.Status, e.From = "tool_result", up.Status, up.ToolCallID
							e.Text = up.Title
							e.Detail = clip(toolText(up.Content), 1500)
							emit(e)
						}
					}
				case "metadata":
					var m metaData
					if json.Unmarshal(sl.Data, &m) == nil {
						for _, v := range m.Metering {
							res.Credits += v.Value
						}
					}
				case "runFinished":
					var f finishData
					if json.Unmarshal(sl.Data, &f) == nil {
						flush()
						res.Final = f.FinalText
						res.OK = f.Status == "success"
						if !res.OK {
							res.Err = "run finished with status " + f.Status
						}
						finished = true
					}
				}
			}
		}
		if err != nil {
			break
		}
	}
	flush()
	if !finished && res.Err == "" {
		res.Err = "stream ended without runFinished"
	}
	return res
}

func firstNonEmpty(ss ...string) string {
	for _, s := range ss {
		if s != "" {
			return s
		}
	}
	return ""
}
