import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  abroadCheck,
  checkProgress,
  compareScenarios,
  exportPlan,
  gpaPlan,
  graduationReportTool,
  getMajorRequirements,
  importCourses,
  importDars,
  listMajors,
  newPlan,
  validatePlan,
} from "./tools.js";

const planInput = z
  .union([z.string(), z.record(z.unknown())])
  .describe("Plan JSON object (version 1, from new_plan/import tools/web app export) or the same as a JSON string. Passed per-call; never stored server-side.");

const majorInput = z
  .string()
  .describe("Samueli major id or alias: cse, cs, ce, ee, me, ae, bioe, cheme, civil, materials.");

function result(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data as Record<string, unknown>,
  };
}

function guard<T>(fn: () => T) {
  try {
    return result(fn());
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: err instanceof Error ? err.message : "Something went wrong in the planner tools.",
        },
      ],
    };
  }
}

export function createServer(): McpServer {
  const server = new McpServer({
    name: "ucla-course-planner",
    version: "2.0.0",
  });

  server.registerTool(
    "list_majors",
    {
      title: "List Samueli majors",
      description:
        "List all 10 UCLA Samueli engineering majors with catalog year, total units, and known data gaps. Start here to identify the student's major.",
      inputSchema: {},
    },
    async () => guard(() => listMajors()),
  );

  server.registerTool(
    "get_major_requirements",
    {
      title: "Get major requirements",
      description:
        "Full requirement groups, courses (units, prerequisites, corequisites), Technical Breadth areas, GE structure, and minors for one Samueli major. This is the source of truth — never invent requirements beyond it; surface unverified/todos flags.",
      inputSchema: { major: majorInput },
    },
    async ({ major }) => guard(() => getMajorRequirements(major)),
  );

  server.registerTool(
    "new_plan",
    {
      title: "Create a new plan",
      description:
        "Scaffold a quarter-by-quarter degree plan for a major, freshman or transfer entry. Returns plan JSON to edit and pass back to validate_plan/check_progress/export_plan.",
      inputSchema: {
        major: majorInput,
        entry: z.enum(["freshman", "transfer"]).optional(),
        startFallYear: z.number().int().optional().describe("Calendar year of the starting Fall term, e.g. 2026."),
      },
    },
    async (args) => guard(() => newPlan(args)),
  );

  server.registerTool(
    "import_dars",
    {
      title: "Import DARS audit text",
      description:
        "Parse pasted UCLA DARS degree-audit text into detected courses plus a plan with prior credit filled in. Tell the student to strip name/UID lines first; confirm the detected list with them before treating it as truth.",
      inputSchema: {
        text: z.string().describe("Pasted DARS audit text (name/UID removed)."),
        major: majorInput,
        entry: z.enum(["freshman", "transfer"]).optional(),
      },
    },
    async (args) => guard(() => importDars(args)),
  );

  server.registerTool(
    "import_courses",
    {
      title: "Import a course list",
      description:
        "Parse a freeform course list (lines like 'CS 31 A', 'MATH 32B', 'PHYSICS 1A (in progress)') into detected courses plus a plan with prior credit filled in.",
      inputSchema: {
        text: z.string(),
        major: majorInput,
        entry: z.enum(["freshman", "transfer"]).optional(),
      },
    },
    async (args) => guard(() => importCourses(args)),
  );

  server.registerTool(
    "validate_plan",
    {
      title: "Validate a plan",
      description:
        "Check a plan for prerequisite/corequisite order, seasonal offerings, unit caps/overload, minor unique-units/residence rules, transfer caps/residency, and study-abroad rules. Fix errors iteratively with the student; surface warnings, don't hide them.",
      inputSchema: { plan: planInput, scenarioId: z.string().optional() },
    },
    async (args) => guard(() => validatePlan(args)),
  );

  server.registerTool(
    "check_progress",
    {
      title: "Check requirement progress",
      description:
        "Requirement-group progress, minor progress, graduation term, unit load, and rough cost estimate for a plan scenario.",
      inputSchema: { plan: planInput, scenarioId: z.string().optional() },
    },
    async (args) => guard(() => checkProgress(args)),
  );

  server.registerTool(
    "compare_scenarios",
    {
      title: "Compare plan scenarios",
      description:
        "Compare every scenario in a plan (e.g. 3yr vs 4yr, with/without minor or study abroad): graduation term, load, rough cost, requirement completion, errors/warnings. Present as a table; recommend only if asked.",
      inputSchema: { plan: planInput },
    },
    async (args) => guard(() => compareScenarios(args)),
  );

  server.registerTool(
    "abroad_check",
    {
      title: "Check study-abroad terms",
      description:
        "Study-abroad terms in a plan vs Samueli/UCEAP rules (max 5 major courses, pre-approval workflow, GPA posting, semester/quarter overlap), plus the approval checklist with lead times and a curated program shortlist.",
      inputSchema: { plan: planInput, scenarioId: z.string().optional() },
    },
    async (args) => guard(() => abroadCheck(args)),
  );

  server.registerTool(
    "export_plan",
    {
      title: "Export a plan",
      description:
        "Export a plan scenario as a markdown quarter-by-quarter table (for the student/adviser), CSV, or plan JSON (opens in the web app).",
      inputSchema: {
        plan: planInput,
        format: z.enum(["md", "csv", "json"]).optional(),
        scenarioId: z.string().optional(),
      },
    },
    async (args) => guard(() => exportPlan(args)),
  );

  server.registerTool(
    "gpa_plan",
    {
      title: "GPA planner",
      description:
        "Required average to hit a target GPA over the plan's remaining graded units, projected cumulative GPA and per-quarter trajectory at an assumed average, plus abroad-grading/repeat-rule notes. AP/transfer/CC units excluded (no UCLA GPA impact); UCEAP abroad units included (grades count).",
      inputSchema: {
        plan: planInput,
        currentGpa: z.number().min(0).max(4),
        currentUnits: z.number().min(0).describe("Units already counted in the current GPA."),
        targetGpa: z.number().min(0).max(4).optional(),
        assumedAverage: z.number().min(0).max(4).optional(),
        scenarioId: z.string().optional(),
      },
    },
    async (args) => guard(() => gpaPlan(args)),
  );

  server.registerTool(
    "graduation_report",
    {
      title: "Graduation-check report",
      description:
        "One-page audit-style graduation report (markdown): requirements met/remaining, units, residency checks, catalog year, warnings, next actions, known data gaps. Print/share friendly.",
      inputSchema: { plan: planInput, scenarioId: z.string().optional() },
    },
    async (args) => guard(() => graduationReportTool(args)),
  );

  return server;
}
