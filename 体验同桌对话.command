#!/bin/zsh
set -eu
exec "${0:A:h}/启动 Lean Coach.command" --everyday "$@"
