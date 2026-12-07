package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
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

// Runner starts one headless agy process per run.
type Runner interface {
	Run(ctx context.Context, runID string, spec RunSpec, emit func(Event)) RunResult
}

type AgyRunner struct {
	Bin  string
	Root string
}

func agyBin() string {
	if bin := os.Getenv("SWARM_AGY_BIN"); bin != "" {
		return bin
	}
	return "agy"
}

func newAgyRunner(root string) *AgyRunner {
	return &AgyRunner{Bin: agyBin(), Root: root}
}

// AgyStatus says whether the installed agy CLI can run the agents.
type AgyStatus struct {
	OK      bool   `json:"ok"`
	Version string `json:"version"`
	Message string `json:"message,omitempty"`
}

// checkAgy runs the binary's --version and --help to verify headless flags.
func checkAgy(bin string) AgyStatus {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	vb, _ := exec.CommandContext(ctx, bin, "--version").Output()
	st := AgyStatus{Version: strings.TrimSpace(string(vb))}
	help, err := exec.CommandContext(ctx, bin, "--help").CombinedOutput()
	if err != nil && len(help) == 0 {
		st.Message = fmt.Sprintf("cannot run %s: %v. Install Antigravity CLI (agy) and authenticate", bin, err)
		return st
	}
	var missing []string
	for _, f := range []string{"--output-format", "--print"} {
		if !strings.Contains(string(help), f) {
			missing = append(missing, f)
		}
	}
	if len(missing) > 0 {
		v := firstNonEmpty(st.Version, bin)
		st.Message = fmt.Sprintf("%s does not support %s, which Sabit Hive needs. Update Antigravity CLI; agents resume by themselves once it is updated", v, strings.Join(missing, " and "))
		return st
	}
	st.OK = true
	return st
}

func (a *AgyRunner) Run(ctx context.Context, runID string, spec RunSpec, emit func(Event)) RunResult {
	cmd := exec.CommandContext(ctx, a.Bin, "-p", spec.Task,
		"--agent", spec.Agent, "--output-format", "stream-json", "--dangerously-skip-permissions")
	cmd.Dir = a.Root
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

type agyStreamLine struct {
	Event      string          `json:"event"`
	StepUpdate *agyStepUpdate  `json:"step_update,omitempty"`
	Result     *agyResultEvent `json:"result,omitempty"`
}

type agyStepUpdate struct {
	StepIndex int    `json:"step_index"`
	State     string `json:"state"`
	StepType  string `json:"step_type"`
	ToolName  string `json:"tool_name"`
	TextDelta string `json:"text_delta"`
	ToolInfo  *struct {
		Name       string         `json:"name"`
		Parameters map[string]any `json:"parameters"`
		Output     string         `json:"output"`
		Error      *struct {
			Type    string `json:"type"`
			Message string `json:"message"`
		} `json:"error"`
	} `json:"tool_info,omitempty"`
}

type agyResultEvent struct {
	Status   string `json:"status"`
	Response string `json:"response"`
	Error    string `json:"error"`
	Usage    struct {
		TotalTokens int `json:"total_tokens"`
	} `json:"usage"`
}

func toolDetail(params map[string]any) string {
	for _, k := range []string{"CommandLine", "command", "Path", "path", "TargetFile", "description"} {
		if v, ok := params[k].(string); ok && v != "" {
			return v
		}
	}
	return ""
}

// parseStream turns agy's stream-json NDJSON output into normalized events.
func parseStream(r io.Reader, base Event, emit func(Event)) RunResult {
	br := bufio.NewReaderSize(r, 1<<20)
	var msg strings.Builder
	var res RunResult
	seenTool := map[int]bool{}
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
			var sl agyStreamLine
			if json.Unmarshal(line, &sl) == nil {
				switch sl.Event {
				case "step_update":
					if sl.StepUpdate == nil {
						break
					}
					up := sl.StepUpdate
					switch up.StepType {
					case "agent_response":
						if up.TextDelta != "" {
							msg.WriteString(up.TextDelta)
						}
					case "tool":
						name := up.ToolName
						var detail, out string
						var errMsg string
						if up.ToolInfo != nil {
							name = firstNonEmpty(up.ToolInfo.Name, name)
							detail = toolDetail(up.ToolInfo.Parameters)
							out = up.ToolInfo.Output
							if up.ToolInfo.Error != nil {
								errMsg = up.ToolInfo.Error.Message
							}
						}
						callID := strconv.Itoa(up.StepIndex)
						if !seenTool[up.StepIndex] {
							flush()
							seenTool[up.StepIndex] = true
							e := base
							e.Kind, e.Text, e.Status = "tool", name, "tool"
							e.Detail = clip(detail, 400)
							e.From = callID
							emit(e)
						}
						if up.State == "DONE" {
							e := base
							e.Kind, e.Text, e.From = "tool_result", name, callID
							if errMsg != "" {
								e.Status = "failed"
								e.Detail = clip(errMsg, 1500)
							} else {
								e.Status = "completed"
								e.Detail = clip(out, 1500)
							}
							emit(e)
						}
					}
				case "result":
					if sl.Result != nil {
						flush()
						res.Final = sl.Result.Response
						res.OK = sl.Result.Status == "SUCCESS"
						if !res.OK {
							res.Err = firstNonEmpty(sl.Result.Error, "run finished with status "+sl.Result.Status)
						}
						if sl.Result.Usage.TotalTokens > 0 {
							res.Credits = float64(sl.Result.Usage.TotalTokens) / 1000.0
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
		res.Err = "stream ended without result"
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
