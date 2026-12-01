"use strict";

(() => {
  const dialog = elements["period-report"];
  const actions = elements["report-actions"];
  const generate = elements["report-generate"];
  const apply = elements["report-apply"];
  const paste = elements["report-paste"];
  const answer = elements["report-answer"];
  const result = elements["report-result"];
  const errorPanel = elements["report-error"];
  const status = elements["report-status"];
  const encoder = new TextEncoder();
  const pageByteLimit = 900;
  let current;

  function splitReport({ heading, entries }) {
    const pages = [];
    let page = heading;
    for (const entry of entries) {
      const next = page + "\n\n" + entry;
      if (page !== heading && encoder.encode(next).length > pageByteLimit) {
        pages.push(page);
        page = heading + "\n\n" + entry;
      } else {
        page = next;
      }
    }
    pages.push(page);
    return pages;
  }

  function showPage(report) {
    const text = report.pages[report.index];
    const { QrCode, QrSegment } = report.qr;
    const code = QrCode.encodeSegments(
      [QrSegment.makeEci(26), QrSegment.makeBytes(encoder.encode(text))],
      QrCode.Ecc.MEDIUM,
    );
    const canvas = elements["report-code"];
    const border = 4;
    const scale = 6;
    canvas.width = canvas.height = (code.size + border * 2) * scale;
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#000";
    for (let y = 0; y < code.size; y++) {
      for (let x = 0; x < code.size; x++) {
        if (code.getModule(x, y)) context.fillRect((x + border) * scale, (y + border) * scale, scale, scale);
      }
    }
    elements["report-text"].textContent = text;
    elements["report-pages"].hidden = report.pages.length === 1;
    elements["report-page-label"].textContent = (report.index + 1) + " / " + report.pages.length;
    elements["report-previous"].disabled = report.index === 0;
    elements["report-next"].disabled = report.index === report.pages.length - 1;
    result.hidden = false;
  }

  async function openReport() {
    const period = state.data?.period;
    if (!period || dialog.open) return;
    const report = { query: { view: period.view, date: period.anchor } };
    current = report;
    setError(errorPanel, "");
    actions.hidden = result.hidden = true;
    answer.value = "";
    elements["report-period"].textContent = elements["range-label"].textContent;
    status.textContent = "選択期間のタスクとコミット履歴を読み込んでいます。";
    dialog.showModal();
    try {
      const data = await api("/api/period-report?" + new URLSearchParams(report.query));
      if (current !== report || !dialog.open) return;
      report.prompt = data.prompt;
      if (!data.task_count) {
        status.textContent = "選択期間に対象のタスクがありません。";
        return;
      }
      report.counts = `${data.task_count}件のタスク · ${data.commit_count}件のコミット`;
      status.textContent = report.counts;
      elements["report-missing-history"].hidden = !data.has_missing_history;
      elements["report-paste-help"].textContent = `${data.model} にプロンプトを渡し、返された JSON を貼り付けます。`;
      paste.open = !data.configured;
      generate.hidden = !data.configured;
      generate.disabled = apply.disabled = false;
      actions.hidden = false;
    } catch (error) {
      if (current !== report || !dialog.open) return;
      status.textContent = "";
      setError(errorPanel, error.message);
    }
  }

  async function makeReport(usePastedAnswer) {
    const report = current;
    if (!report || report.busy) return;
    report.busy = true;
    const payload = usePastedAnswer ? { ...report.query, answer: answer.value } : report.query;
    generate.disabled = apply.disabled = true;
    setError(errorPanel, "");
    result.hidden = true;
    status.textContent = usePastedAnswer ? "回答を確認しています。" : "コミット履歴を AI で要約しています。";
    try {
      const data = await send("POST", "/api/period-report", payload);
      const { default: qr } = await import("/vendor/qrcodegen.js");
      if (current !== report || !dialog.open) return;
      report.qr = qr;
      report.pages = splitReport(data);
      report.index = 0;
      showPage(report);
      status.textContent = report.counts;
      result.scrollIntoView({ block: "nearest" });
    } catch (error) {
      if (current !== report || !dialog.open) return;
      status.textContent = report.counts;
      setError(errorPanel, error.message);
      errorPanel.scrollIntoView({ block: "nearest" });
    } finally {
      report.busy = false;
      if (current === report) generate.disabled = apply.disabled = false;
    }
  }

  async function copyReportText(text, message) {
    const report = current;
    try {
      await copy(text, dialog);
      if (current === report && dialog.open) status.textContent = message;
    } catch (error) {
      if (current === report && dialog.open) setError(errorPanel, error.message);
    }
  }

  elements["open-period-report"].addEventListener("click", openReport);
  elements["close-period-report"].addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { if (!dialog.open) current = null; });
  elements["report-copy-prompt"].addEventListener("click", () => copyReportText(current.prompt, "AI プロンプトをコピーしました。"));
  elements["report-copy-text"].addEventListener("click", () =>
    copyReportText(current.pages[current.index], "表示中の作業概要をコピーしました。"));
  generate.addEventListener("click", () => makeReport(false));
  apply.addEventListener("click", () => makeReport(true));
  elements["report-previous"].addEventListener("click", () => { current.index--; showPage(current); });
  elements["report-next"].addEventListener("click", () => { current.index++; showPage(current); });
})();
