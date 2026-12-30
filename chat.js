/* =============================================================================
 * chat.js — Member <-> coach chat
 * -----------------------------------------------------------------------------
 * UI only: every message goes through Store (sendMessage / messages / markRead).
 * Storage is this browser, so a message is only visible on the device it was
 * typed on. Delivery between phones needs an online database behind Store;
 * until then DEVICE_ONLY shows that limit to both sides.
 * ========================================================================== */

const Chat = (() => {
  const { el, modal, photoOf, toast } = UI;
  const DEVICE_ONLY = true;

  /* ------------------------------- Buttons ------------------------------- */

  /** Unread counter; `who` is "member:<id>", "coach:<id>" or "inbox". */
  function badge(who) {
    const b = el("span.badge-n", { "data-unread": who });
    paint(b);
    return b;
  }

  function paint(b) {
    const [side, id] = b.dataset.unread.split(":");
    const n = side === "inbox" ? Store.unreadForCoach() : Store.unread(id, side);
    b.textContent = String(n);
    b.hidden = n === 0;
  }

  function refreshBadges() {
    document.querySelectorAll("[data-unread]").forEach(paint);
  }

  function memberButton(id) {
    return el("button.btn.primary.chat-fab", { onClick: () => open(id, "member") }, [
      el("span", { text: "Chat with Coach" }), badge("member:" + id),
    ]);
  }

  function coachButton(id) {
    return el("button.btn.sm", { onClick: () => open(id, "coach") }, [
      el("span", { text: "Chat" }), badge("coach:" + id),
    ]);
  }

  function inboxButton() {
    return el("button.btn.ghost", { onClick: openInbox }, [
      el("span", { text: "Messages" }), badge("inbox"),
    ]);
  }

  /** Run `fn` on every store change for as long as `node` is on the page. */
  function whileOpen(node, fn) {
    const stop = Store.subscribe(() => (node.isConnected ? fn() : stop()));
  }

  /* ----------------------------- Conversation ---------------------------- */
  function open(playerId, side) {
    const p = Store.getPlayer(playerId);
    if (!p) return;
    const asCoach = side === "coach";

    modal((close) => {
      const log = el("div.chat-log", { role: "log", "aria-live": "polite" });
      const input = el("textarea.inp", {
        rows: "1", maxlength: "1000", dir: "auto",
        placeholder: "Write a message", "aria-label": "Message",
      });

      function draw() {
        const list = Store.messages(playerId);
        log.innerHTML = "";
        if (!list.length) {
          log.append(el("div.empty", {
            text: asCoach ? "No messages yet." : "Ask Coach John about your training.",
          }));
        }
        list.forEach((m) =>
          log.append(
            el("div.chat-msg", { class: m.from === side ? "mine" : "" }, [
              el("div.chat-text", { text: m.text, dir: "auto" }),
              el("div.chat-time", { text: fmtTime(m.at) }),
            ])
          )
        );
        log.scrollTop = log.scrollHeight;
      }

      async function send() {
        const text = input.value;
        if (!text.trim()) return;
        input.value = "";
        if (!(await Store.sendMessage(playerId, side, text))) {
          input.value = text;
          toast("Message not sent", "info");
        }
        input.focus();
      }

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
      });

      const box = el("div.chat", {}, [
        el("div.editor-head", {}, [
          el("div.chat-who", {}, [
            el("img", { src: asCoach ? photoOf(p) : "./coach.jpg", alt: "" }),
            el("h2", { text: asCoach ? p.name : "Coach John" }),
          ]),
          el("button.modal-close", { text: "✕", "aria-label": "Close chat", onClick: close }),
        ]),
        DEVICE_ONLY
          ? el("div.chat-note", { text: "Preview: messages stay on this device and are not sent to other phones yet." })
          : null,
        log,
        el("div.chat-form", {}, [
          input,
          el("button.btn.primary", { type: "button", text: "Send", onClick: send }),
        ]),
      ]);

      draw();
      const seen = () => { if (!document.hidden) Store.markRead(playerId, side); };
      whileOpen(box, () => { draw(); seen(); });
      requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; seen(); });
      return box;
    });
  }

  /* ------------------------------ Coach inbox ---------------------------- */
  function openInbox() {
    modal((close) => {
      const list = el("div.inbox");
      function draw() {
        list.innerHTML = "";
        const last = (p) => Store.messages(p.id).slice(-1)[0];
        const talks = Store.state.players
          .filter(last)
          .sort((a, b) => last(b).at.localeCompare(last(a).at));
        if (!talks.length) list.append(el("div.empty", { text: "No messages from members yet." }));
        talks.forEach((p) =>
          list.append(
            el("button.inbox-row", { onClick: () => open(p.id, "coach") }, [
              el("img", { src: photoOf(p), alt: "" }),
              el("div.inbox-info", {}, [
                el("div.inbox-name", { text: p.name }),
                el("div.inbox-last", {
                  dir: "auto",
                  text: (last(p).from === "coach" ? "You: " : "") + last(p).text,
                }),
              ]),
              badge("coach:" + p.id),
            ])
          )
        );
      }
      draw();
      const box = el("div", {}, [
        el("div.editor-head", {}, [
          el("h2", { text: "Messages" }),
          el("button.modal-close", { text: "✕", "aria-label": "Close messages", onClick: close }),
        ]),
        list,
      ]);
      whileOpen(box, draw);
      return box;
    });
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString()
      ? time
      : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + ", " + time;
  }

  return { memberButton, coachButton, inboxButton, refreshBadges };
})();
