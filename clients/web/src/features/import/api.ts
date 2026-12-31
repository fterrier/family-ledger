import { api, ok, resourceId } from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { useWritten } from "../../lib/kept";
import { useCollection, useReload } from "../../lib/ledger";
import { type Setting, settingsOf } from "./settings";

type Resource = components["schemas"]["ImporterResource"];
export type ImportResult = components["schemas"]["ImportResult"];

/** A file an importer takes, as its plugin declares it. */
export type FileDescriptor = {
  name: string;
  label: string;
  accept: string[];
  required: boolean;
};

export type Importer = {
  name: string;
  displayName: string;
  files: FileDescriptor[];
  settings: Setting[];
  /** The stored settings. */
  config: Record<string, unknown>;
};

const text = (value: unknown, fallback: string) =>
  typeof value === "string" ? value : fallback;

/** The importer's declared files and settings, read from the loosely
 * typed resource (the API types them as free JSON). */
function fromResource(resource: Resource): Importer {
  const files = (resource.file_descriptors ?? []).map((d) => ({
    name: text(d.name, ""),
    label: text(d.label, text(d.name, "File")),
    accept: Array.isArray(d.accept)
      ? d.accept.filter((a): a is string => typeof a === "string")
      : [],
    required: d.required === true,
  }));
  return {
    name: resource.name,
    displayName: resource.display_name,
    files,
    settings: settingsOf(resource.schema ?? {}),
    config: resource.config ?? {},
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

/** Stores an importer's settings. */
export function useSaveSettings() {
  const written = useWritten();
  return async (importer: Importer, config: Record<string, unknown>) => {
    const saved = ok(
      await api.PATCH("/importers/{importer}", {
        params: {
          path: { importer: resourceId(importer.name) },
          query: { update_mask: "config" },
        },
        body: { config },
      }),
    );
    written.saved("importers", fromResource(saved));
  };
}

/** Runs an import: the files by their declared names, and the settings
 * changed for this run as its config (over the stored one). Reloads what
 * imports write. */
export function useRunImport() {
  const reload = useReload();
  return async (
    importer: Importer,
    files: Record<string, File>,
    options: Record<string, unknown>,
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
