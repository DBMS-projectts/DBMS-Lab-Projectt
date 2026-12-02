// Member and circulation-desk panels (Phase 4). Load AFTER app.js:
// reuses api() and reads the signed-in profile from window.currentMe.
(function () {
  const mySection = document.getElementById("my-library");
  const circSection = document.getElementById("circulation");
  const myMessage = document.getElementById("my-message");
  const circMessage = document.getElementById("circ-message");

  function cell(text) {
    const td = document.createElement("td");
    td.textContent = text == null || text === "" ? "–" : String(text);
    return td;
  }
  function row(values) {
    const tr = document.createElement("tr");
    values.forEach(value => tr.append(cell(value)));
    return tr;
  }
  function fillTable(bodyId, rows, renderRow, emptyText) {
    const body = document.getElementById(bodyId);
    body.replaceChildren();
    if (!rows.length) {
      const tr = document.createElement("tr");
      const td = cell(emptyText);
      td.colSpan = 8;
      tr.append(td);
      body.append(tr);
      return;
    }
    rows.forEach(item => body.append(renderRow(item)));
  }
  function actionButton(label, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  /* ---------------- Member panel: my loans, fines, reservations --------- */
  window.loadMemberPanels = async function () {
    const me = window.currentMe;
    if (!me || !me.memberId) { mySection.hidden = true; return; }
    mySection.hidden = false;
    myMessage.textContent = "";
    try {
      const [loans, fines, reservations] = await Promise.all([
        api("/borrowings/my"), api("/fines/my"), api("/reservations/my")
      ]);
      fillTable("my-loans-body", loans, loan => row([
        loan.title, loan.accession_number, loan.issue_date, loan.due_date,
        loan.current_status
      ]), "No active loans.");
      fillTable("my-fines-body", fines, fine => row([
        fine.title, fine.fine_amount, fine.total_paid, fine.balance_due, fine.fine_status
      ]), "No fines. 🎉");
      fillTable("my-reservations-body", reservations, reservation => {
        const tr = row([reservation.title, reservation.reservation_date, reservation.reservation_status]);
        const actionCell = document.createElement("td");
        if (reservation.reservation_status === "PENDING" || reservation.reservation_status === "READY") {
          actionCell.append(actionButton("Cancel", async () => {
            try {
              await api("/reservations/" + reservation.reservation_id + "/cancel", { method: "POST" });
              await window.loadMemberPanels();
            } catch (error) { myMessage.textContent = "Cancel failed: " + error.message; }
          }));
        }
        tr.append(actionCell);
        return tr;
      }, "No reservations.");
    } catch (error) {
      myMessage.textContent = "Could not load your library data: " + error.message;
    }
  };

  /* ---------------- Staff panel: circulation, fines, reports ----------- */
  let lastReport = "inventory";

  async function loadActiveLoans() {
    const loans = await api("/borrowings");
    fillTable("active-loans-body", loans, loan => {
      const tr = row([loan.member_name, loan.title, loan.accession_number, loan.due_date, loan.current_status]);
      const actions = document.createElement("td");
      actions.className = "panel-actions";
      actions.append(
        actionButton("Return", async () => {
          try {
            await api("/borrowings/" + loan.borrowing_id + "/return", { method: "POST" });
            circMessage.textContent = "Returned: " + loan.title;
            await loadActiveLoans();
          } catch (error) { circMessage.textContent = "Return failed: " + error.message; }
        }),
        actionButton("Renew", async () => {
          try {
            const result = await api("/borrowings/" + loan.borrowing_id + "/renew", { method: "POST" });
            circMessage.textContent = "Renewed. New due date: " + (result.due_date || "see list");
            await loadActiveLoans();
          } catch (error) { circMessage.textContent = "Renew failed: " + error.message; }
        })
      );
      tr.append(actions);
      return tr;
    }, "No active loans.");
  }

  async function loadAuditLog() {
    const wrap = document.getElementById("audit-wrap");
    const me = window.currentMe;
    if (!me || String(me.role).toUpperCase() !== "ADMIN") { wrap.hidden = true; return; }
    wrap.hidden = false;
    try {
      const logs = await api("/admin/audit-logs");
      fillTable("audit-body", logs.slice(0, 50), log => row([
        log.created_at, log.username, log.action, log.request_path, log.status_code
      ]), "No audit entries yet.");
    } catch (error) {
      circMessage.textContent = "Audit log failed: " + error.message;
    }
  }

  window.loadStaffPanels = async function () {
    const me = window.currentMe;
    const staff = me && ["ADMIN", "LIBRARIAN"].includes(String(me.role || "").toUpperCase());
    if (!staff) { circSection.hidden = true; return; }
    circSection.hidden = false;
    try { await loadActiveLoans(); } catch (error) {
      circMessage.textContent = "Could not load active loans: " + error.message;
    }
    await loadAuditLog();
  };

  document.getElementById("issue-form").addEventListener("submit", async event => {
    event.preventDefault();
    const data = new FormData(event.target);
    circMessage.textContent = "Issuing…";
    try {
      const copy = await api("/copies/by-accession/" + encodeURIComponent(data.get("accession").trim()));
      const result = await api("/borrowings/issue", {
        method: "POST",
        body: JSON.stringify({ memberId: Number(data.get("memberId")), copyId: copy.copy_id || copy.id })
      });
      circMessage.textContent = "Issued. Due date: " + (result.due_date || "see active loans");
      event.target.reset();
      await loadActiveLoans();
    } catch (error) {
      circMessage.textContent = "Issue failed: " + error.message;
    }
  });

  document.getElementById("fine-lookup-form").addEventListener("submit", async event => {
    event.preventDefault();
    const memberId = Number(new FormData(event.target).get("memberId"));
    const box = document.getElementById("fine-lookup-result");
    box.replaceChildren();
    try {
      const result = await api("/fines/member/" + memberId);
      const balances = result.balances || result.fines || [];
      if (!balances.length) { box.append(cell("No fines for this member.")); return; }
      balances.forEach(fine => {
        const line = document.createElement("div");
        line.className = "fine-row";
        const label = document.createElement("span");
        label.textContent = "Fine #" + fine.fine_id + " · " + (fine.title || "")
          + " · amount " + fine.fine_amount + " · paid " + fine.total_paid
          + " · due " + fine.balance_due + " · " + fine.fine_status;
        line.append(label);
        if (Number(fine.balance_due) > 0) {
          const amount = document.createElement("input");
          amount.type = "number"; amount.min = "0.01"; amount.step = "0.01";
          amount.placeholder = "Amount";
          const pay = actionButton("Record cash payment", async () => {
            try {
              await api("/fines/" + fine.fine_id + "/payments", {
                method: "POST",
                body: JSON.stringify({ amount: Number(amount.value), method: "CASH" })
              });
              circMessage.textContent = "Payment recorded for fine #" + fine.fine_id;
              event.target.requestSubmit();
            } catch (error) { circMessage.textContent = "Payment failed: " + error.message; }
          });
          const reason = document.createElement("input");
          reason.type = "text"; reason.placeholder = "Waive reason (required)";
          const waive = actionButton("Waive", async () => {
            try {
              await api("/fines/" + fine.fine_id + "/waive", {
                method: "POST",
                body: JSON.stringify({ amount: amount.value ? Number(amount.value) : null, reason: reason.value.trim() })
              });
              circMessage.textContent = "Fine #" + fine.fine_id + " waived.";
              event.target.requestSubmit();
            } catch (error) { circMessage.textContent = "Waive failed: " + error.message; }
          });
          line.append(amount, pay, reason, waive);
        }
        box.append(line);
      });
    } catch (error) {
      circMessage.textContent = "Fine lookup failed: " + error.message;
    }
  });

  function renderReport(rows) {
    const box = document.getElementById("report-result");
    box.replaceChildren();
    if (!rows.length) { box.append(cell("No rows.")); return; }
    const table = document.createElement("table");
    table.className = "patron-table";
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    Object.keys(rows[0]).forEach(key => {
      const th = document.createElement("th");
      th.textContent = key;
      headRow.append(th);
    });
    head.append(headRow);
    const body = document.createElement("tbody");
    rows.forEach(item => {
      const tr = document.createElement("tr");
      Object.values(item).forEach(value => tr.append(cell(value)));
      body.append(tr);
    });
    table.append(head, body);
    box.append(table);
  }

  document.getElementById("report-form").addEventListener("submit", async event => {
    event.preventDefault();
    lastReport = new FormData(event.target).get("report");
    try {
      renderReport(await api("/reports/" + lastReport));
    } catch (error) {
      circMessage.textContent = "Report failed: " + error.message;
    }
  });

  document.getElementById("report-download").addEventListener("click", async () => {
    try {
      const response = await fetch(API_BASE + "/reports/" + lastReport + "/export", { headers: { ...authHeader() } });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const blob = await response.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = lastReport + ".csv";
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      circMessage.textContent = "CSV download failed: " + error.message;
    }
  });
})();
