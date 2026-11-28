import { Document } from "yaml";
import { headingFromName } from "./paths.js";
import { serializeYamlDocument } from "./document.js";

export function skillFileText(name: string, description: string): string {
  const doc = new Document();
  doc.set("name", name);
  doc.set("description", description);

  return `---\n${serializeYamlDocument(doc)}---\n\n# ${headingFromName(name)}\n`;
}

/**
 * A workflow file's frontmatter holds no `name`: the file or folder name is the
 * workflow's name. Everything after it is the body an agent reads in place.
 */
export function workflowFileText(name: string, description: string): string {
  const doc = new Document();
  doc.set("description", description);

  return `---\n${serializeYamlDocument(doc)}---\n\n# ${headingFromName(name)}\n`;
}
