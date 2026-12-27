/** After successful worker apply, notify admins (email + push). */
module.exports = function patchApplyAdminNotify(text) {
  if (text.includes("worker_applied_to_admins")) return text;

  const old = `    setLoading(false);
    if (avatarWarning) setError(avatarWarning);
    setStep("success");
  }`;

  const neu = `    setLoading(false);
    if (avatarWarning) setError(avatarWarning);
    setStep("success");
    // Notify admins (email + push) — fire and forget
    try {
      fetch("/api/push/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "worker_applied_to_admins", workerId: userId }),
      }).catch(() => {});
    } catch {
      /* ignore */
    }
  }`;

  if (text.includes(old)) {
    return text.replace(old, neu);
  }

  // Fallback: after last setStep("success") before "if (checking)"
  const checkIdx = text.indexOf("if (checking)");
  if (checkIdx > 0) {
    const lastSuccess = text.lastIndexOf('setStep("success");', checkIdx);
    if (lastSuccess > 0) {
      const insertAt = lastSuccess + 'setStep("success");'.length;
      const inject = `
    try {
      fetch("/api/push/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "worker_applied_to_admins", workerId: userId }),
      }).catch(() => {});
    } catch {
      /* ignore */
    }`;
      return text.slice(0, insertAt) + inject + text.slice(insertAt);
    }
  }
  return text;
};
