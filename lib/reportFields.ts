// Report builder fields (RPT-05, Part 40): the only fields a custom report can show, filter, group or sort.
// Shared by the API (lib/api/reportBuilder.ts) and the browser.
export type FieldType = "text" | "date" | "number" | "boolean";
export type Field = { label: string; type: FieldType };

export const SOURCES = {
  documents: {
    label: "Documents",
    fields: {
      document_number: { label: "Document number", type: "text" },
      title: { label: "Title", type: "text" },
      artifact_num: { label: "Artifact number", type: "text" },
      artifact_name: { label: "Artifact", type: "text" },
      zone: { label: "Zone", type: "text" },
      status: { label: "Status", type: "text" },
      country: { label: "Country", type: "text" },
      site: { label: "Site", type: "text" },
      owner: { label: "Owner", type: "text" },
      author: { label: "Author", type: "text" },
      version: { label: "Version", type: "text" },
      file_name: { label: "File name", type: "text" },
      created_at: { label: "Created", type: "date" },
      approved_at: { label: "Approved", type: "date" },
      effective_date: { label: "Effective date", type: "date" },
      expiry_date: { label: "Expiry date", type: "date" },
      received_date: { label: "Received date", type: "date" },
      checked_out: { label: "Checked out", type: "boolean" },
    },
  },
  placeholders: {
    label: "Expected documents",
    fields: {
      artifact_num: { label: "Artifact number", type: "text" },
      artifact_name: { label: "Artifact", type: "text" },
      title: { label: "Title", type: "text" },
      level: { label: "Level", type: "text" },
      country: { label: "Country", type: "text" },
      site: { label: "Site", type: "text" },
      status: { label: "Status", type: "text" },
      due_date: { label: "Due date", type: "date" },
      responsible_org: { label: "Responsible organisation", type: "text" },
      source: { label: "Source", type: "text" },
      created_at: { label: "Created", type: "date" },
    },
  },
  tasks: {
    label: "Workflow tasks",
    fields: {
      task_type: { label: "Task", type: "text" },
      status: { label: "Status", type: "text" },
      document: { label: "Document", type: "text" },
      assignee_role: { label: "Assigned role", type: "text" },
      due_at: { label: "Due", type: "date" },
      overdue: { label: "Overdue", type: "boolean" },
      outcome: { label: "Outcome", type: "text" },
      cycle: { label: "Cycle", type: "number" },
      created_at: { label: "Created", type: "date" },
      completed_at: { label: "Completed", type: "date" },
    },
  },
} as const satisfies Record<string, { label: string; fields: Record<string, Field> }>;
export type SourceKey = keyof typeof SOURCES;

export const OPS = ["is", "is_not", "contains", "before", "after", "empty", "not_empty"] as const;
export type Op = (typeof OPS)[number];
