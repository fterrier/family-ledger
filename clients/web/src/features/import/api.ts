import { api, ok, resourceId } from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { useCollection, useReload } from "../../lib/ledger";

type Resource = components["schemas"]["ImporterResource"];
export type ImportResult = components["schemas"]["ImportResult"];

/** A file an importer takes, as its plugin declares it. */
export type FileDescriptor = {
  name: string;
  label: string;
  accept: string[];
  required: boolean;
};

/** An option a run needs (from the schema's `required`), such as a date. */
export type RunOption = { key: string; label: string; type: "date" | "text" };

export type Importer = {
  name: string;
  displayName: string;
  files: FileDescriptor[];
  options: RunOption[];
};

const text = (value: unknown, fallback: string) =>
  typeof value === "string" ? value : fallback;
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};

/** A field name as a label: "balance_assertions" → "Balance assertions". */
export const humanize = (key: string) =>
  key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");

/** The importer's declared files and required options, read from the
 * loosely typed resource (the API types them as free JSON). */
function fromResource(resource: Resource): Importer {
  const files = (resource.file_descriptors ?? []).map((d) => ({
    name: text(d.name, ""),
    label: text(d.label, text(d.name, "File")),
    accept: Array.isArray(d.accept)
      ? d.accept.filter((a): a is string => typeof a === "string")
      : [],
    required: d.required === true,
  }));
  const schema = resource.schema ?? {};
  const properties = record(schema.properties);
  const required = Array.isArray(schema.required) ? schema.required : [];
  const options = required
    .filter((key): key is string => typeof key === "string")
    .map((key): RunOption => {
      const property = record(properties[key]);
      return {
        key,
        label: text(property.title, humanize(key)),
        type: property.format === "date" ? "date" : "text",
      };
    });
  return {
    name: resource.name,
    displayName: resource.display_name,
    files,
    options,
  };
}

export const useImporters = () =>
  useCollection("importers", async () => {
    const data = ok(await api.GET("/importers"));
    return {
      items: data.importers.map(fromResource),
      next: data.next_page_token,
    };
  });

/** Runs an import: the files by their declared names, and the options as
 * the run's config (over the stored one). Reloads what imports write. */
export function useRunImport() {
  const reload = useReload();
  return async (
    importer: Importer,
    files: Record<string, File>,
    options: Record<string, string>,
  ): Promise<ImportResult> => {
    const { result } = ok(
      await api.POST("/importers/{importer}:import", {
        params: { path: { importer: resourceId(importer.name) } },
        // The schema leaves the form out (the server reads it itself), but
        // the serializer only runs for a body.
        body: files as never,
        bodySerializer: () => {
          const form = new FormData();
          for (const [name, file] of Object.entries(files)) {
            form.append(name, file);
          }
          if (Object.keys(options).length > 0) {
            form.append("config_override", JSON.stringify(options));
          }
          return form;
        },
      }),
    );
    reload(
      "transactions",
      "balance-assertions",
      "attachments",
      "prices",
      "commodities",
      "accounts",
    );
    return result;
  };
}
