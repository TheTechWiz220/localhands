/**
 * Institute cohort + signup date on admin Verify (pending) cards:
 * - load cohort_source + created_at
 * - dropdown so admin can set GTMI / USET / GTHI / independent
 * - persist cohort on Approve / Reject / Suspend when changed
 * - show when the user signed up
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

  // Type: cohort_source + created_at on PendingWorker
  if (!content.includes("cohort_source?: string | null")) {
    if (content.includes("certificates: { title: string; media_url: string }[];")) {
      content = content.replace(
        "certificates: { title: string; media_url: string }[];\n};",
        "certificates: { title: string; media_url: string }[];\n  cohort_source?: string | null;\n  created_at?: string | null;\n};"
      );
    } else if (content.includes("proof_urls: string[];\n};")) {
      content = content.replace(
        "proof_urls: string[];\n};",
        "proof_urls: string[];\n  cohort_source?: string | null;\n  created_at?: string | null;\n};"
      );
    }
  } else if (!content.includes("created_at?: string | null")) {
    content = content.replace(
      "cohort_source?: string | null;\n};",
      "cohort_source?: string | null;\n  created_at?: string | null;\n};"
    );
  }

  // Select: ensure cohort_source + created_at on pending load
  // Try richest → simplest base selects (pre-inject)
  const selectPairs = [
    [
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, spoken_languages")',
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, spoken_languages, cohort_source, created_at")',
    ],
    [
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, spoken_languages, cohort_source")',
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, spoken_languages, cohort_source, created_at")',
    ],
    [
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone")',
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, cohort_source, created_at")',
    ],
    [
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, cohort_source")',
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, whatsapp_phone, cohort_source, created_at")',
    ],
    [
      '.select("id, full_name, location_area, bio, verification_status, avatar_url")',
      '.select("id, full_name, location_area, bio, verification_status, avatar_url, cohort_source, created_at")',
    ],
  ];
  for (const [from, to] of selectPairs) {
    if (content.includes(from) && !content.includes(to)) {
      content = content.replace(from, to);
      break;
    }
  }

  // Enriched mapping — cohort_source
  if (!content.includes("cohort_source: p.cohort_source")) {
    if (content.includes("certificates: [],")) {
      content = content.replace(
        "certificates: [],",
        "certificates: [],\n        cohort_source: p.cohort_source || null,\n        created_at: p.created_at || null,"
      );
    } else if (
      content.includes("proof_urls: (media || []).map((m: any) => m.media_url),")
    ) {
      content = content.replace(
        "proof_urls: (media || []).map((m: any) => m.media_url),",
        "proof_urls: (media || []).map((m: any) => m.media_url),\n        cohort_source: p.cohort_source || null,\n        created_at: p.created_at || null,"
      );
    }
  } else if (!content.includes("created_at: p.created_at")) {
    content = content.replace(
      "cohort_source: p.cohort_source || null,",
      "cohort_source: p.cohort_source || null,\n        created_at: p.created_at || null,"
    );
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

  // UI: signup date under location on pending card
  if (!content.includes("Signed up") && content.includes("{w.location_area || \"Area not set\"}")) {
    content = content.replace(
      `{w.location_area || "Area not set"}
                      </p>`,
      `{w.location_area || "Area not set"}
                      </p>
                      {w.created_at && (
                        <p className="text-xs text-gray-400 mt-0.5">
                          Signed up{" "}
                          {new Date(w.created_at).toLocaleDateString(undefined, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </p>
                      )}`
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
