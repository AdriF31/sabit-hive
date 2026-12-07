//go:build !unix

package main

import "os/exec"

func killTree(cmd *exec.Cmd) {}
