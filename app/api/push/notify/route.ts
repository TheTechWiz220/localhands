import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { sendPushToUser, sendPushToUsers } from "@/lib/push/server";
import { sendAdminEmail } from "@/lib/email/admin";

export const runtime = "nodejs";

type Body = {
  type?:
    | "request_to_worker"
    | "claim_to_client"
    | "accepted_to_client"
    | "job_ad_to_workers"
    | "counter_to_other"
    | "counter_accepted_to_other"
    | "declined_to_other"
    | "cancelled_to_other"
    | "completed_to_other"
    | "payment_paid_to_worker"
    | "payment_confirmed_to_client"
    | "worker_verified"
    | "worker_rejected"
    | "worker_suspended"
    | "test_report_to_admins"
    | "test_review_to_tester"
    | "worker_applied_to_admins";
  jobRequestId?: string;
  workerId?: string;
  assignmentId?: string;
};

function otherParty(
  job: { client_id: string; worker_id: string | null },
  userId: string
): string | null {
  if (job.client_id === userId) return job.worker_id;
  if (job.worker_id === userId) return job.client_id;
  return null;
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as Body;
    const type = body.type;
    if (!type) {
      return NextResponse.json({ error: "type required" }, { status: 400 });
    }

    const admin = createServiceClient();

    // --- Worker verification (admin only) ---
    if (
      type === "worker_verified" ||
      type === "worker_rejected" ||
      type === "worker_suspended"
    ) {
      const workerId = body.workerId?.trim();
      if (!workerId) {
        return NextResponse.json({ error: "workerId required" }, { status: 400 });
      }

      const { data: caller } = await admin
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (caller?.role !== "admin") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const payload =
        type === "worker_verified"
          ? {
              title: "You're verified",
              body: "Your LocalHands profile was approved. You can now receive job requests.",
              url: "/jobs",
              tag: `verify-${workerId}`,
            }
          : type === "worker_rejected"
            ? {
                title: "Application update",
                body: "Your LocalHands application was not approved. You can re-apply later.",
                url: "/apply",
                tag: `reject-${workerId}`,
              }
            : {
                title: "Verification removed",
                body: "Your LocalHands verification was removed. Contact support if this is unexpected.",
                url: "/profile",
                tag: `suspend-${workerId}`,
              };

      const result = await sendPushToUser(workerId, payload);
      return NextResponse.json({ ok: true, ...result });
    }

    // --- Test campaign: report submitted → all admins ---
    if (type === "test_report_to_admins") {
      const assignmentId = body.assignmentId?.trim();
      if (!assignmentId) {
        return NextResponse.json({ error: "assignmentId required" }, { status: 400 });
      }

      const { data: assignment } = await admin
        .from("test_assignments")
        .select("id, user_id, campaign_id, status")
        .eq("id", assignmentId)
        .maybeSingle();

      if (!assignment || assignment.user_id !== user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const { data: campaign } = await admin
        .from("test_campaigns")
        .select("id, title")
        .eq("id", assignment.campaign_id)
        .maybeSingle();

      const { data: profile } = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();

      const { data: admins } = await admin
        .from("profiles")
        .select("id")
        .eq("role", "admin");

      const adminIds = (admins || [])
        .map((a) => a.id)
        .filter((id) => id !== user.id);

      const testerName = profile?.full_name?.trim() || "A tester";
      const campTitle = campaign?.title?.trim() || "Test campaign";

      const result = await sendPushToUsers(adminIds, {
        title: "Test report submitted",
        body: `${testerName} · ${campTitle}`,
        url: "/admin/testing",
        tag: `test-report-${assignment.id}`,
      });
      return NextResponse.json({ ok: true, admins: adminIds.length, ...result });
    }

    // --- Test campaign: admin accept/reject → tester ---
    if (type === "test_review_to_tester") {
      const assignmentId = body.assignmentId?.trim();
      if (!assignmentId) {
        return NextResponse.json({ error: "assignmentId required" }, { status: 400 });
      }

      const { data: caller } = await admin
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (caller?.role !== "admin") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const { data: assignment } = await admin
        .from("test_assignments")
        .select("id, user_id, campaign_id, status")
        .eq("id", assignmentId)
        .maybeSingle();

      if (!assignment?.user_id) {
        return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
      }

      const { data: campaign } = await admin
        .from("test_campaigns")
        .select("title")
        .eq("id", assignment.campaign_id)
        .maybeSingle();

      const status = assignment.status;
      const campTitle = campaign?.title?.trim() || "Test campaign";
      const accepted = status === "accepted" || status === "paid";
      const rejected = status === "rejected";

      const payload = accepted
        ? {
            title: "Test report accepted",
            body: `Your report for ${campTitle} was accepted. Reward pending.`,
            url: "/testing",
            tag: `test-ok-${assignment.id}`,
          }
        : rejected
          ? {
              title: "Test report not accepted",
              body: `Your report for ${campTitle} was not accepted.`,
              url: "/testing",
              tag: `test-no-${assignment.id}`,
            }
          : {
              title: "Test report updated",
              body: `${campTitle} · status: ${status}`,
              url: "/testing",
              tag: `test-${status}-${assignment.id}`,
            };

      const result = await sendPushToUser(assignment.user_id, payload);
      return NextResponse.json({ ok: true, ...result });
    }

    // --- New worker application → all admins (email + push) ---
    if (type === "worker_applied_to_admins") {
      const workerId = body.workerId?.trim() || user.id;

      if (workerId !== user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const { data: profile } = await admin
        .from("profiles")
        .select("id, full_name, location_area, whatsapp_phone, cohort_source, verification_status, role")
        .eq("id", workerId)
        .maybeSingle();

      if (!profile || profile.role !== "worker") {
        return NextResponse.json({ error: "Worker profile not found" }, { status: 404 });
      }

      const { data: skills } = await admin
        .from("worker_skills")
        .select("skill")
        .eq("worker_id", workerId);

      const skillList =
        (skills || []).map((s) => s.skill).filter(Boolean).join(", ") || "—";
      const name = profile.full_name?.trim() || "New applicant";
      const area = profile.location_area?.trim() || "—";
      const phone = profile.whatsapp_phone?.trim() || "—";
      const cohort = profile.cohort_source
        ? String(profile.cohort_source).toUpperCase()
        : "Independent";

      const { data: admins } = await admin
        .from("profiles")
        .select("id")
        .eq("role", "admin");

      const adminIds = (admins || []).map((a) => a.id);

      const pushResult = await sendPushToUsers(adminIds, {
        title: "New worker application",
        body: `${name} · ${skillList} · ${area}`,
        url: "/admin",
        tag: `apply-${workerId}`,
      });

      const emailResult = await sendAdminEmail({
        subject: `LocalHands: new worker application — ${name}`,
        text: [
          "A new worker applied and is pending verification.",
          "",
          `Name: ${name}`,
          `Skills: ${skillList}`,
          `Area: ${area}`,
          `WhatsApp: ${phone}`,
          `Cohort: ${cohort}`,
          `Status: ${profile.verification_status || "pending"}`,
          "",
          "Review in admin:",
          "https://app.localhands.gm/admin",
          "",
          `Worker id: ${workerId}`,
        ].join("\n"),
        html: `<p>A new worker applied and is <b>pending verification</b>.</p>
<ul>
<li><b>Name:</b> ${name}</li>
<li><b>Skills:</b> ${skillList}</li>
<li><b>Area:</b> ${area}</li>
<li><b>WhatsApp:</b> ${phone}</li>
<li><b>Cohort:</b> ${cohort}</li>
</ul>
<p><a href="https://app.localhands.gm/admin">Open admin panel</a></p>
<p style="color:#666;font-size:12px">Worker id: ${workerId}</p>`,
      });

      return NextResponse.json({
        ok: true,
        admins: adminIds.length,
        push: pushResult,
        email: emailResult,
      });
    }

    const jobRequestId = body.jobRequestId?.trim();
    if (!jobRequestId) {
      return NextResponse.json({ error: "jobRequestId required" }, { status: 400 });
    }

    const { data: job, error } = await admin
      .from("job_requests")
      .select(
        "id, title, skill_needed, location_area, budget, client_id, worker_id, status, counter_amount"
      )
      .eq("id", jobRequestId)
      .maybeSingle();

    if (error || !job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    if (job.client_id !== user.id && job.worker_id !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const title = job.title || job.skill_needed || "Job";
    const area = job.location_area ? ` in ${job.location_area}` : "";
    const budget =
      job.budget != null ? ` · GMD ${Number(job.budget).toLocaleString()}` : "";
    const counterAmt =
      job.counter_amount != null
        ? ` · GMD ${Number(job.counter_amount).toLocaleString()}`
        : "";

    if (type === "request_to_worker") {
      if (!job.worker_id || job.client_id !== user.id) {
        return NextResponse.json({ error: "Invalid request notify" }, { status: 400 });
      }
      const result = await sendPushToUser(job.worker_id, {
        title: "New job request",
        body: `${title}${area}${budget}`,
        url: "/jobs",
        tag: `req-${job.id}`,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (type === "claim_to_client" || type === "accepted_to_client") {
      if (!job.client_id || job.worker_id !== user.id) {
        return NextResponse.json({ error: "Invalid claim notify" }, { status: 400 });
      }
      const result = await sendPushToUser(job.client_id, {
        title: type === "claim_to_client" ? "Job claimed" : "Request accepted",
        body: `A worker responded: ${title}${area}`,
        url: "/jobs",
        tag: `claim-${job.id}`,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (type === "job_ad_to_workers") {
      if (job.client_id !== user.id || job.worker_id) {
        return NextResponse.json({ error: "Invalid job ad notify" }, { status: 400 });
      }

      const skill = (job.skill_needed || "").trim();
      let workerIds: string[] = [];

      if (skill) {
        const { data: skillRows } = await admin
          .from("worker_skills")
          .select("worker_id")
          .eq("skill", skill);
        const candidates = [
          ...new Set((skillRows || []).map((r) => r.worker_id).filter(Boolean)),
        ];
        if (candidates.length) {
          const { data: profiles } = await admin
            .from("profiles")
            .select("id")
            .in("id", candidates)
            .eq("role", "worker")
            .eq("verification_status", "verified");
          workerIds = (profiles || []).map((p) => p.id);
        }
      }

      if (!workerIds.length) {
        const { data: allWorkers } = await admin
          .from("profiles")
          .select("id")
          .eq("role", "worker")
          .eq("verification_status", "verified");
        workerIds = (allWorkers || []).map((p) => p.id);
      }

      workerIds = workerIds.filter((id) => id !== user.id);

      const result = await sendPushToUsers(workerIds, {
        title: "New job available",
        body: `${title}${area}${budget}`,
        url: "/jobs",
        tag: `ad-${job.id}`,
      });
      return NextResponse.json({ ok: true, workers: workerIds.length, ...result });
    }

    if (type === "counter_to_other") {
      const target = otherParty(job, user.id);
      if (!target) {
        return NextResponse.json({ error: "No other party" }, { status: 400 });
      }
      const result = await sendPushToUser(target, {
        title: "New counter-offer",
        body: `${title}${area}${counterAmt || budget}`,
        url: "/jobs",
        tag: `counter-${job.id}`,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (type === "counter_accepted_to_other") {
      const target = otherParty(job, user.id);
      if (!target) {
        return NextResponse.json({ error: "No other party" }, { status: 400 });
      }
      const result = await sendPushToUser(target, {
        title: "Counter accepted",
        body: `Price agreed for ${title}${area}${budget}`,
        url: "/jobs",
        tag: `counter-ok-${job.id}`,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (
      type === "declined_to_other" ||
      type === "cancelled_to_other" ||
      type === "completed_to_other"
    ) {
      const target = otherParty(job, user.id);
      if (!target) {
        return NextResponse.json({ error: "No other party" }, { status: 400 });
      }
      const copy =
        type === "declined_to_other"
          ? { title: "Job declined", body: `${title}${area} was declined.` }
          : type === "cancelled_to_other"
            ? { title: "Job cancelled", body: `${title}${area} was cancelled.` }
            : {
                title: "Job completed",
                body: `${title}${area} was marked completed.`,
              };
      const result = await sendPushToUser(target, {
        ...copy,
        url: "/jobs",
        tag: `${type}-${job.id}`,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (type === "payment_paid_to_worker") {
      if (job.client_id !== user.id || !job.worker_id) {
        return NextResponse.json({ error: "Invalid payment notify" }, { status: 400 });
      }
      const result = await sendPushToUser(job.worker_id, {
        title: "Payment recorded",
        body: `Client marked ${title} as paid${budget}. Please confirm.`,
        url: "/jobs",
        tag: `paid-${job.id}`,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (type === "payment_confirmed_to_client") {
      if (job.worker_id !== user.id || !job.client_id) {
        return NextResponse.json({ error: "Invalid confirm notify" }, { status: 400 });
      }
      const result = await sendPushToUser(job.client_id, {
        title: "Payment confirmed",
        body: `Worker confirmed payment for ${title}${area}.`,
        url: "/jobs",
        tag: `pay-ok-${job.id}`,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ error: "Unknown type" }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Notify failed" },
      { status: 500 }
    );
  }
}
