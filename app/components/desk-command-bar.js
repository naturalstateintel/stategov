/* Keyboard entry for the same overlays as the inline Desk override drawer. */
(() => {
  const { ui, db, esc } = SG;
  const grace = 5 * 60 * 1000;
  let last, pending = false, undoToast;
  const active = () => SG.account?.operator === true && !!SG.account.id && !SG.auth?.stale?.();
  const owner = () => active() && JSON.stringify([SG.account.id, SG.account.org]);
  const available = item => !!item && item === last && item.owner === owner() && Date.now() < item.until;
  const preview = (bill, kind, payload, meeting) => {
    const fields = [["Bill", bill], ["Operation", kind], ...(meeting ? [["Meeting", meeting]] : []), ...Object.entries(payload)];
    return '<dl class="desk-command-preview">' + fields.map(([label, value]) =>
      '<div><dt>' + esc(label) + '</dt><dd>' + esc(String(Array.isArray(value) ? value.join(", ") : value)) + '</dd></div>').join("") + '</dl>';
  };
  function vote(args) {
    const match = /^(pass|fail)(?:\s+(?:(\d+)-(\d+)|voice(?:\s+vote)?))?(?:\s+nays:\s*(.*))?$/i.exec(args);
    if (!match) return { error: "Use vote pass or fail, followed by a tally or voice." };
    const payload = { event_type: "committee_vote", motion_type: "do_pass", outcome: match[1].toLowerCase() === "pass" ? "passed" : "failed" };
    if (match[2]) {
      payload.yeas = Number(match[2]);
      payload.nays = Number(match[3]);
      if (![payload.yeas, payload.nays].every(Number.isSafeInteger)) return { error: "Vote counts must be whole, safe integers." };
    }
    if (match[4] !== undefined) {
      const names = match[4].split(",").map(s => s.trim());
      if (names.some(s => !s || !/^[\p{L}\p{M} .’'-]+$/u.test(s))) return { error: "Enter a name after each comma in nays." };
      if (new Set(names.map(s => s.toLowerCase())).size !== names.length) return { error: "Each named nay must be unique." };
      if (payload.nays !== undefined && names.length > payload.nays) return { error: "Named nays exceed the nay tally." };
      payload.named_nays = names;
    }
    return { payload };
  }
  function nextAgenda(jurisdiction, ref, bill) {
    const today = SG.time.ymd(SG.clock.now());
    const agendas = db.editorialMeetings(jurisdiction).filter(m => m.date >= today && m.bills.some(b => b.ref === ref));
    const byId = new Map(agendas.map(m => [m.id, m]));
    const candidates = db.hearings().filter(h => h.date >= today && h.status !== "done").flatMap(h => {
      const host = db.editorialTarget("hearing:" + h.hearing_id);
      const agenda = byId.get(host.id);
      return agenda && !host.cancelled ? [{ host, agenda, at: h.scheduled?.at || h.date }] : [];
    }).sort((a, b) => a.at.localeCompare(b.at));
    if (!candidates.length) return { error: "No upcoming agenda lists " + bill + "." };
    const first = candidates[0];
    if (candidates.slice(1).some(c => c.at.slice(0, 10) === first.at.slice(0, 10) &&
      (c.at === first.at || c.at.length === 10 || first.at.length === 10))) return { error: "Multiple matching agendas. Choose the meeting in Desk override." };
    return first;
  }
  function parse(text) {
    if (/^undo$/i.test(text)) return available(last) ? { undo: last, html: preview(last.bill, "Revoke", { overlay: last.row.id, command: last.text }) }
      : { error: "No recent desk command to undo." };
    const match = /^(?:([a-z0-9]+):)?((?:HB|SB|HCR|SCR|HJR|SJR|HR|SR)\d+)(?:\s+(\w+))?(?:\s+(.+))?$/i.exec(text);
    if (!match) return { error: "Enter a bill number and command, or undo." };
    const [, session, number, verb = "", args = ""] = match;
    const id = number.toUpperCase();
    const catalog = session ? SG.lane.bills.all() : SG.lane.bills.now();
    const keys = new Set(catalog.filter(b => b.id === id).map(b => b.key));
    const bundled = db.bill(id);
    if (bundled?.ref && (session || !SG.hidesSession(bundled.ref.split(":")[1]))) keys.add(bundled.ref.slice(5));
    const bills = [...keys].filter(key => !session || key.startsWith(session.toUpperCase() + ":"));
    if (!bills.length) return { error: "Bill " + number.toUpperCase() + " is absent from this catalog." };
    if (bills.length > 1) return { error: "Select a session: " + bills.join(", ") };
    const bill = bills[0], ref = "bill:" + bill;
    let target = db.editorialTarget(ref), subject, meeting, payload, official = null, kind = "manual_event", field = kind;
    switch (verb.toLowerCase()) {
      case "defer": case "undefer": {
        if (args) return { error: "End the command after defer or undefer." };
        const first = nextAgenda(target.jurisdiction, ref, bill);
        if (first.error) return first;
        target = first.host;
        subject = first.agenda.bills.find(b => b.ref === ref);
        meeting = first.agenda.label;
        kind = "status_override";
        field = "is_deferred";
        official = subject.deferred;
        payload = { is_deferred: verb.toLowerCase() === "defer", meeting_id: target.id };
        break;
      }
      case "amend": {
        const amendment = /^([HS][1-9]\d*)\s+(adopted|filed|failed|withdrawn)$/i.exec(args);
        if (!amendment) return { error: "Use amend H1 followed by adopted, filed, failed, or withdrawn." };
        const outcome = amendment[2].toLowerCase();
        payload = { event_type: "amendment_" + (outcome === "failed" ? "rejected" : outcome), designation: amendment[1].toUpperCase() };
        break;
      }
      case "vote": {
        const parsed = vote(args);
        if (parsed.error) return parsed;
        payload = parsed.payload;
        break;
      }
      case "note":
        if (!args) return { error: "Enter the desk note after note." };
        field = kind = "editorial_note";
        payload = { note: args };
        break;
      default: return { error: "Choose defer, undefer, amend, vote, or note." };
    }
    const value = field === "manual_event" ? payload : field === "is_deferred" ? payload.is_deferred : args;
    return { target, bill, edit: { field, kind, subject, payload, value, official_value: official }, html: preview(bill, kind, payload, meeting) };
  }

  async function revoke(item) {
    if (!available(item)) throw new Error("No recent desk command to undo.");
    await db.undoEditorial(item.target, item.row);
    last = null;
    undoToast?.close();
    SG.render();
    ui.toast("Override undone");
  }
  function open() {
    if (!active() || pending || ui.topLayer()?.panel.querySelector(".desk-command")) return;
    undoToast?.close();
    const openedBy = owner();
    let timer;
    const sheet = ui.sheet('<form class="editorial-form desk-command"><label>Command<input name="command" autocomplete="off" spellcheck="false" placeholder="Bill and command, or undo"></label>' +
      '<div role="status" aria-live="polite"></div><button class="sg-btn sg-btn--primary" type="submit" disabled>Apply command</button></form>',
      { title: "Desk command", from: document.activeElement, focus: "input", onClose: () => clearTimeout(timer) });
    const form = sheet.panel.querySelector("form"), input = form.elements.command, status = form.querySelector('[role="status"]'), submit = form.querySelector("button");
    let shown;
    const update = () => {
      clearTimeout(timer);
      const parsed = parse(input.value.trim());
      shown = parsed.html;
      submit.disabled = !!parsed.error;
      if (parsed.error) status.textContent = input.value ? parsed.error : "";
      else status.innerHTML = parsed.html;
      if (parsed.undo) timer = setTimeout(update, Math.max(1, parsed.undo.until - Date.now()));
      return parsed;
    };
    input.oninput = update;
    form.onsubmit = async event => {
      event.preventDefault();
      if (pending || owner() !== openedBy) return;
      const previous = shown;
      const text = input.value.trim(), parsed = update();
      if (parsed.error || parsed.html !== previous) return;
      pending = form.inert = true;
      try {
        if (parsed.undo) await revoke(parsed.undo);
        else {
          const row = await db.saveEditorial(parsed.target, parsed.edit);
          const item = { row, target: parsed.target, bill: parsed.bill, text, owner: openedBy, until: Date.now() + grace };
          last = item;
          undoToast?.close();
          SG.render();
          undoToast = ui.toast(row.local ? "Override saved on this device" : "Override saved", { undo: async () => {
            if (pending) return;
            pending = true;
            try { await revoke(item); } catch (error) { ui.toast(error.message); } finally { pending = false; }
          } });
          undoToast.el.classList.add("desk-command-toast");
        }
      } catch (error) {
        if (sheet.layer.isConnected) status.textContent = error.message;
        else if (owner() === openedBy) ui.toast(error.message);
      } finally { pending = form.inert = false; }
    };
  }
  SG.deskCommand = { active, open, preview };
})();
