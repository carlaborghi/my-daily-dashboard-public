#!/bin/bash
# Hook de Claude Code (PreToolUse en Bash) para este proyecto:
#  1) no deja commitear ni pushear estando en main (cada cambio va en su rama y entra por PR);
#  2) antes de cada git commit corre npm test y lo frena si algún test falla.
# Sale con 2 para bloquear: Claude recibe el motivo por stderr.

cmd=$(jq -r '.tool_input.command // ""')

# Solo nos importan los comandos que commitean o pushean
echo "$cmd" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+(commit|push)([[:space:]]|$)' || exit 0

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
branch=$(git branch --show-current 2>/dev/null)

# Si el mismo comando crea o cambia de rama antes (git switch -c …), no se sabe en cuál va a quedar: no se frena por rama
switches=$(echo "$cmd" | grep -Eq 'git[[:space:]]+(switch|checkout)' && echo yes)

if [ "$branch" = "main" ] && [ -z "$switches" ]; then
  if echo "$cmd" | grep -Eq 'git[[:space:]]+commit'; then
    echo "Bloqueado: estás en main. Creá una rama (feature/, fix/, test/ o docs/) y commiteá ahí." >&2
    exit 2
  fi
  # Borrar ramas remotas desde main sí se permite (limpieza después del merge)
  if echo "$cmd" | grep -Eq 'git[[:space:]]+push' && ! echo "$cmd" | grep -Eq -- '--delete|(^|[[:space:]])-d([[:space:]]|$)'; then
    echo "Bloqueado: estás en main. Nunca se pushea directo a main: pusheá una rama y abrí un PR." >&2
    exit 2
  fi
fi

if echo "$cmd" | grep -Eq 'git[[:space:]]+commit'; then
  if ! out=$(npm test 2>&1); then
    echo "Bloqueado: npm test falla, así que no se commitea. Resumen:" >&2
    echo "$out" | grep -E '^(not ok|✖|ℹ (pass|fail))' | head -20 >&2
    exit 2
  fi
fi
exit 0
