# Email the newly flagged townships (not the ones already sent).
# Needs repository secrets: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_TO (comma separated).
# Without them it does nothing. Keeps data/notified.json so each township is sent once.
import json, os, smtplib, sys
from email.message import EmailMessage
from pathlib import Path

root = Path(__file__).resolve().parent.parent
alerts = json.loads((root / "data" / "alerts.json").read_text(encoding="utf-8"))
state_path = root / "data" / "notified.json"
sent = set(json.loads(state_path.read_text(encoding="utf-8"))) if state_path.exists() else set()

new = [it for it in alerts.get("items", []) if str(it["c"]) not in sent]
if not new:
    print("nothing new"); sys.exit(0)

host, user, pw, to = (os.environ.get(k) for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_TO"))
if not all([host, user, pw, to]):
    print("SMTP secrets not set; skipping email"); sys.exit(0)

lines = [f"{it['k']}{it['n']}：新裸露地 {it['haBare']} 公頃，植被減少 {it['haLoss']} 公頃，中心 {it['lat']:.3f}, {it['lon']:.3f}" for it in new]
msg = EmailMessage()
msg["Subject"] = f"Earth Diff 疑似地表變化（{len(new)} 個鄉鎮）"
msg["From"] = user
msg["To"] = to
msg.set_content(
    "以下是衛星初篩結果，只代表可能有明顯變化，不是已確認的災害。\n"
    "請到現場或向主管機關查證後再行動。\n\n" + "\n".join(lines) +
    f"\n\n清單：https://black-tea666888.github.io/earth-diff/alerts.html\n"
)
port = int(os.environ.get("SMTP_PORT", "465"))
with smtplib.SMTP_SSL(host, port) if port == 465 else smtplib.SMTP(host, port) as s:
    if port != 465:
        s.starttls()
    s.login(user, pw)
    s.send_message(msg)
print(f"sent {len(new)}")

sent |= {str(it["c"]) for it in new}
state_path.write_text(json.dumps(sorted(sent), ensure_ascii=False) + "\n", encoding="utf-8")
