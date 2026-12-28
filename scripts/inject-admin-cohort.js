/**
 * Institute cohort on admin Verify (pending) cards:
 * - load cohort_source
 * - dropdown so admin can set GTMI / USET / GTHI / independent
 * - persist on Approve / Reject / Suspend when changed
 */
module.exports = function injectAdminCohort(content) {
  // Import helpers
  if (!content.includes('from "@/lib/cohort"')) {
    if (content.includes('from "@/lib/pricing";')) {
      content = content.replace(
        'from "@/lib/pricing";',
        'from "@/lib/pricing";\nimport { COHORT_OPTIONS, cohortLabel } from "@/lib/cohort";'
      );
    } else if (content.includes('from "@/lib/supabase/client";')) {
      content = content.replace(
        'from "@/lib/supabase/client";',
        'from "@/lib/supabase/client";\nimport { COHORT_OPTIONS, cohortLabel } from "@/lib/cohort";'
      );
    }
  }

  // Type: add cohort_source on PendingWorker
  if (!content.includes("cohort_source?: string | null")) {
    if (content.includes("certificates: { title: string; media_url: string }[];")) {
      content = content.replace(
        "certificates: { title: string; media_url: string }[];\n};",
        "certificates: { title: string; media_url: string }[];\n  cohort_source?: string | null;\n};"
      );
    } else if (content.includes("proof_urls: string[];\n};")) {
      content = content.replace(
        "proof_urls: string[];\n};",
        "proof_urls: string[];\n  cohort_source?: string | null;\n};"
      );
    }
  }

  // Select column (post-whatsapp / post-languages variants)
  const selects = [
    '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, spoken_languages")',
    '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone")',
    '.select("id, full_name, location_area, bio, verification_status, avatar_url")',
  ];
  for (const s of selects) {
    if (content.includes(s)) {
      const withCohort = s.replace('")', ', cohort_source")');
      if (!content.includes(withCohort)) {
        content = content.replace(s, withCohort);
      }
      break;
    }
  }

  // Enriched mapping
  if (!content.includes("cohort_source: p.cohort_source")) {
    if (content.includes("certificates: [],")) {
      content = content.replace(
        "certificates: [],",
        "certificates: [],\n        cohort_source: p.cohort_source || null,"
      );
    } else if (
      content.includes("proof_urls: (media || []).map((m: any) => m.media_url),")
    ) {
      content = content.replace(
        "proof_urls: (media || []).map((m: any) => m.media_url),",
        "proof_urls: (media || []).map((m: any) => m.media_url),\n        cohort_source: p.cohort_source || null,"
      );
    }
  }

  // Local edit state next to idChecked
  if (!content.includes("cohortEdits")) {
    if (content.includes("const [idChecked, setIdChecked]")) {
      content = content.replace(
        "const [idChecked, setIdChecked] = useState<Record<string, boolean>>({});",
        "const [idChecked, setIdChecked] = useState<Record<string, boolean>>({});\n  const [cohortEdits, setCohortEdits] = useState<Record<string, string>>({});"
      );
    }
  }

  // Persist cohort_source on setStatus when admin changed the dropdown
  if (
    !content.includes("payload.cohort_source") &&
    content.includes("verification_status: status")
  ) {
    content = content.replace(
      `const payload: Record<string, unknown> = {
      verification_status: status,
      is_verified: status === "verified",
      updated_at: new Date().toISOString(),
    };`,
      `const payload: Record<string, unknown> = {
      verification_status: status,
      is_verified: status === "verified",
      updated_at: new Date().toISOString(),
    };
    if (Object.prototype.hasOwnProperty.call(cohortEdits, workerId)) {
      payload.cohort_source = cohortEdits[workerId] || null;
    }`
    );
  }

  // UI dropdown — insert immediately before the Approve/Reject flex row
  if (!content.includes("Training institute")) {
    const marker = `                  <div className="flex gap-2 pt-1">
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={actingId === w.id || !idChecked[w.id]}
                      onClick={() => setStatus(w.id, "verified")}
                    >`;

    const dropdown = `                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">Training institute</label>
                    <select
                      value={
                        cohortEdits[w.id] !== undefined
                          ? cohortEdits[w.id]
                          : w.cohort_source || ""
                      }
                      onChange={(e) =>
                        setCohortEdits((prev) => ({
                          ...prev,
                          [w.id]: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border bg-white text-sm focus:outline-none focus:ring-2 focus:ring-green-600"
                    >
                      <option value="">None — independent</option>
                      {COHORT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    {cohortLabel(
                      cohortEdits[w.id] !== undefined
                        ? cohortEdits[w.id]
                        : w.cohort_source
                    ) && (
                      <p className="text-xs text-green-700 mt-1">
                        Tagged:{" "}
                        {cohortLabel(
                          cohortEdits[w.id] !== undefined
                            ? cohortEdits[w.id]
                            : w.cohort_source
                        )}
                      </p>
                    )}
                  </div>

`;

    if (content.includes(marker)) {
      content = content.replace(marker, dropdown + marker);
    } else {
      // Fallback without idChecked in disabled (older markup)
      const marker2 = `                  <div className="flex gap-2 pt-1">
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={actingId === w.id}
                      onClick={() => setStatus(w.id, "verified")}
                    >`;
      if (content.includes(marker2)) {
        content = content.replace(marker2, dropdown + marker2);
      }
    }
  }

  return content;
};
