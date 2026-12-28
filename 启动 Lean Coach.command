#!/bin/zsh
set -eu

# Resolve the real script location even when opened through the desktop link.
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.elan/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  print '未找到 Node.js。请先安装 Node.js，再重新双击启动入口。'
  if [[ -t 0 ]]; then read -r '?按回车关闭……'; fi
  exit 1
fi

if ! node scripts/start.mjs "$@"; then
  if [[ -t 0 ]]; then read -r '?按回车关闭……'; fi
  exit 1
fi
