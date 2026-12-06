"use strict";

(() => {
  const dialog = elements["period-report"];
  const actions = elements["report-actions"];
  const apply = elements["report-apply"];
  const answer = elements["report-answer"];
  const result = elements["report-result"];
  const errorPanel = elements["report-error"];
  const status = elements["report-status"];
  const encoder = new TextEncoder();
  const pageByteLimit = 900;
  let current;

  function splitReport(text) {
    const pages = [];
    let page = "";
    let bytes = 0;
    for (const character of text) {
      const size = encoder.encode(character).length;
      if (bytes + size > pageByteLimit) {
        pages.push(page);
        page = "";
        bytes = 0;
      }
      page += character;
      bytes += size;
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
    const report = { query: { date: period.anchor } };
    current = report;
    setError(errorPanel, "");
    actions.hidden = result.hidden = true;
    answer.value = "";
    elements["report-period"].textContent = "";
    status.textContent = "選択期間のタスクとコミット履歴を読み込んでいます。";
    dialog.showModal();
    try {
      const data = await api("/api/period-report?" + new URLSearchParams(report.query));
      if (current !== report || !dialog.open) return;
      report.prompt = data.prompt;
      elements["report-period"].textContent = data.start + "〜" + data.end + "（日本時間）";
      if (!data.task_count) {
        status.textContent = "対象週に、タスクIDと指定作者が一致するコミットはありません。";
        return;
      }
      report.counts = `${data.task_count}件のタスク · ${data.commit_count}件のコミット`;
      status.textContent = report.counts;
      elements["report-paste-help"].textContent = `${data.model} にプロンプトを渡し、返された週報全文を貼り付けます。`;
      apply.disabled = false;
      actions.hidden = false;
    } catch (error) {
      if (current !== report || !dialog.open) return;
      status.textContent = "";
      setError(errorPanel, error.message);
    }
  }

  async function makeReport() {
    const report = current;
    if (!report || report.busy) return;
    const text = answer.value;
    if (!text.trim()) {
      setError(errorPanel, "AI が作成した週報を貼り付けてください。");
      return;
    }
    report.busy = true;
    apply.disabled = true;
    setError(errorPanel, "");
    result.hidden = true;
    status.textContent = "QR コードを作成しています。";
    try {
      const { default: qr } = await import("/vendor/qrcodegen.js");
      if (current !== report || !dialog.open) return;
      report.qr = qr;
      report.pages = splitReport(text);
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
      if (current === report) apply.disabled = false;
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
    copyReportText(current.pages.join(""), "週報全文をコピーしました。"));
  apply.addEventListener("click", makeReport);
  elements["report-previous"].addEventListener("click", () => { current.index--; showPage(current); });
  elements["report-next"].addEventListener("click", () => { current.index++; showPage(current); });
})();
