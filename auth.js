/* =============================================================================
 * auth.js — PIN login modals (trainee + trainer)
 * -----------------------------------------------------------------------------
 * There are no usernames, passwords or accounts. Access is granted purely via
 * a 4-digit PIN entered on a modern keypad. A wrong PIN triggers an animated
 * shake + error message.
 * ========================================================================== */

const Auth = (() => {
  const { el, modal, toast } = UI;

  /**
   * Show a 4-digit PIN pad.
   * @param {object} cfg { title, subtitle, verify(pin)->bool, onSuccess() }
   */
  function pinPad({ title, subtitle, accent, verify, onSuccess }) {
    modal((close) => {
      const PIN_LEN = 4; // codes are 4 digits
      let pin = "";
      let done = false; // stops a double submit (4th digit + Enter)
      const dots = el("div.pin-dots");
      const errorEl = el("div.pin-error", { text: "" });

      function renderDots() {
        dots.innerHTML = "";
        for (let i = 0; i < PIN_LEN; i++) {
          const d = el("div.pin-dot");
          if (i < pin.length) d.classList.add("filled");
          dots.append(d);
        }
      }

      function fail(problem) {
        errorEl.textContent = problem;
        const card = errorEl.closest(".pin-card");
        card.classList.remove("shake");
        void card.offsetWidth; // reflow to restart animation
        card.classList.add("shake");
        pin = "";
        renderDots();
        if (navigator.vibrate) navigator.vibrate(120);
      }

      async function submit() {
        if (done || pin.length !== PIN_LEN) return;
        done = true;                      // one check at a time
        errorEl.textContent = "Checking…";
        const problem = await verify(pin);
        if (!problem) {
          errorEl.textContent = "";
          const card = errorEl.closest(".pin-card");
          card.classList.add("success");
          setTimeout(() => {
            close();
            onSuccess();
          }, 420);
        } else {
          done = false;
          fail(problem);
        }
      }

      function press(n) {
        if (done || pin.length >= PIN_LEN) return;
        pin += n;
        errorEl.textContent = "";
        renderDots();
        if (pin.length === PIN_LEN) setTimeout(submit, 180);
      }

      function backspace() {
        if (done) return;
        pin = pin.slice(0, -1);
        renderDots();
      }

      // Physical keyboard support.
      const keyHandler = (e) => {
        // Stop Enter from also re-clicking the button that opened this pad.
        if (/^[0-9]$/.test(e.key) || e.key === "Enter" || e.key === "Backspace") e.preventDefault();
        if (/^[0-9]$/.test(e.key)) press(e.key);
        else if (e.key === "Backspace") backspace();
        else if (e.key === "Enter" && pin.length === PIN_LEN) submit();
      };
      document.addEventListener("keydown", keyHandler);

      const pad = el("div.pin-grid");
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "✓"].forEach(
        (k) => {
          const btn = el("button.pin-key", { type: "button", text: k });
          if (k === "⌫") btn.classList.add("alt"), (btn.onclick = backspace);
          else if (k === "✓")
            btn.classList.add("go"), (btn.onclick = submit);
          else btn.onclick = () => press(k);
          pad.append(btn);
        }
      );

      renderDots();

      const card = el("div.pin-card", {
        style: accent ? `--accent:${accent}` : "",
      }, [
        el("button.modal-close", { type: "button", text: "✕", onClick: () => {
          document.removeEventListener("keydown", keyHandler);
          close();
        } }),
        el("div.pin-title", { text: title }),
        el("div.pin-sub", { text: subtitle || "" }),
        dots,
        errorEl,
        pad,
      ]);

      // Clean up the key listener when the modal closes via overlay click.
      const observer = new MutationObserver(() => {
        if (!document.body.contains(card)) {
          document.removeEventListener("keydown", keyHandler);
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });

      return card;
    });
  }

  /** Member login: the unique code alone decides whose account opens. */
  function loginMember(onSuccess) {
    let id = null;
    pinPad({
      title: "Member Login",
      subtitle: "Enter your personal 4-digit code",
      verify: async (pin) => {
        try { id = await Store.loginMember(pin); return ""; }
        catch (e) { return Store.explain(e); }
      },
      onSuccess: () => {
        const p = Store.getPlayer(id);
        if (!p) return;
        toast("Welcome back, " + p.name.split(" ")[0], "success");
        onSuccess(id);
      },
    });
  }

  /** Coach login: e-mail + password (the coach account controls everything). */
  function loginTrainer(onSuccess) {
    modal((close) => {
      const email = el("input.inp", { type: "email", autocomplete: "username", inputmode: "email", required: "true" });
      const pass = el("input.inp", { type: "password", autocomplete: "current-password", required: "true" });
      const msg = el("div.form-msg", { role: "status" });
      const go = el("button.btn.primary", { type: "submit", text: "Log in" });

      const form = el("form.editor", {
        onSubmit: async (e) => {
          e.preventDefault();
          if (go.disabled) return;
          go.disabled = true;
          msg.textContent = "Checking…";
          try {
            await Store.loginCoach(email.value, pass.value);
            close();
            toast("Welcome, Coach John", "success");
            onSuccess();
          } catch (err) {
            msg.textContent = Store.explain(err);
            go.disabled = false;
          }
        },
      }, [
        el("div.editor-head", {}, [
          el("h2", { text: "Coach Login" }),
          el("button.modal-close", { type: "button", text: "✕", "aria-label": "Close", onClick: close }),
        ]),
        el("label.form-field.full", {}, [el("span", { text: "Email" }), email]),
        el("label.form-field.full.gap-top", {}, [el("span", { text: "Password" }), pass]),
        msg,
        el("div.editor-actions", {}, [
          el("button.btn.ghost", {
            type: "button", text: "Forgot password",
            onClick: async () => {
              if (!email.value.trim()) { msg.textContent = "Type your email first"; return; }
              try { await Store.resetCoachPassword(email.value); } catch (e) { /* same answer either way */ }
              msg.textContent = "If that email is the coach's, a reset link is on its way.";
            },
          }),
          go,
        ]),
      ]);
      setTimeout(() => email.focus(), 60);
      return form;
    });
  }

  return { loginMember, loginTrainer };
})();
