//go:build unix

package main

import (
	"os/exec"
	"syscall"
	"time"
)

// killTree makes cancelling the command's context kill the whole process group, so
// children such as npm or go test do not outlive a stopped or deleted project.
func killTree(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return nil
		}
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
	cmd.WaitDelay = 5 * time.Second
}
