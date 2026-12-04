#!/usr/bin/env bash
set -euo pipefail
timers=()
for item in 'fix:5min:3min' 'settlement:7min:4min' 'ml:45min:10min'; do
  IFS=: read -r job interval delay <<< "$item"
  name="sevenx-native-$job.timer"
  cat > "/etc/systemd/system/$name" <<EOF
[Unit]
Description=Agendamento 7x Intelligence ($job)

[Timer]
OnActiveSec=$delay
OnUnitInactiveSec=$interval
AccuracySec=30s
Unit=sevenx-native-job@$job.service

[Install]
WantedBy=timers.target
EOF
  timers+=("$name")
done
systemctl daemon-reload
systemctl enable --now "${timers[@]}"
systemctl list-timers 'sevenx-native-*' --no-pager
