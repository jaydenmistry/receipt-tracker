import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { installLink, keyFrom, SHORTCUT_FILE, uploadLink } from "@/lib/shortcut/link";
import { plist, UNSIGNED, workflow } from "@/lib/shortcut/file";

const KEY = "Zq3_9dKx-Zq3_9dKx-Zq3_9dKx-Zq3_9dKx-Zq3_9dK";
const LINK = uploadLink("https://receipts.example.com", KEY);

/* eslint-disable @typescript-eslint/no-explicit-any -- walks a file format of Apple's */
type Step = { WFWorkflowActionIdentifier: string; WFWorkflowActionParameters: any };
const steps = workflow.WFWorkflowActions as unknown as Step[];
const kind = (s: Step) => s.WFWorkflowActionIdentifier.replace("is.workflow.actions.", "");

type Answer = { problem?: string; added?: string; ok?: true };
interface Sent {
  method: string;
  url: string;
  key: string | null;
  file?: unknown;
}

/** Runs the Shortcut the way an iPhone would, as far as the steps it uses. */
function run({ shared = [], camera = "photo", answer }: { shared?: unknown[]; camera?: string; answer: (sent: Sent) => Answer }) {
  const out = new Map<string, unknown[]>();
  const vars = new Map<string, unknown[]>();
  const said: string[] = [];
  const sent: Sent[] = [];
  const value = (ref: any): unknown[] => {
    if (ref.Type === "ExtensionInput") return shared;
    if (ref.Type === "Variable") return vars.get(ref.VariableName) ?? [];
    if (!out.has(ref.OutputUUID)) throw new Error(`nothing has made ${ref.OutputName} yet`);
    return out.get(ref.OutputUUID)!;
  };
  const words = ({ Value: { string, attachmentsByRange } }: any) => [...(string as string)].map((c, i) => (c === "\uFFFC" ? value(attachmentsByRange[`{${i}, 1}`]).join("\n") : c)).join("");
  const endOf = (i: number, modes: number[]) => {
    const group = steps[i]!.WFWorkflowActionParameters.GroupingIdentifier;
    return steps.findIndex((s, j) => j > i && s.WFWorkflowActionParameters.GroupingIdentifier === group && modes.includes(s.WFWorkflowActionParameters.WFControlFlowMode));
  };

  const play = (start: number, stop: number): "stopped" | unknown[] => {
    let last: unknown[] = [];
    for (let i = start; i < stop; i++) {
      const p = steps[i]!.WFWorkflowActionParameters;
      const give = (x: unknown[]) => {
        out.set(p.UUID, x);
        last = x;
      };
      switch (kind(steps[i]!)) {
        case "gettext":
          give([LINK]); // what the question at the start filled in
          break;
        case "setvariable":
          vars.set(p.WFVariableName, value(p.WFInput.Value));
          break;
        case "takephoto":
          give([camera]);
          break;
        case "downloadurl": {
          const [header] = p.WFHTTPHeaders.Value.WFDictionaryFieldValueItems;
          expect(words(header.WFKey)).toBe("Authorization");
          const url = new URL(words(p.WFURL));
          url.hash = ""; // never sent
          const [field] = p.WFFormValues?.Value.WFDictionaryFieldValueItems ?? [];
          if (field) expect([p.WFHTTPBodyType, field.WFItemType, words(field.WFKey)]).toEqual(["Form", 5, "file"]);
          const files = field && value(field.WFValue.Value.Value);
          if (files) expect(files).toHaveLength(1);
          sent.push({ method: p.WFHTTPMethod, url: url.href, key: keyFrom(words(header.WFValue)), ...(files && { file: files[0] }) });
          give([JSON.stringify(answer(sent.at(-1)!))]);
          break;
        }
        case "detect.dictionary":
          give([JSON.parse(String(value(p.WFInput.Value)[0]))]);
          break;
        case "getvalueforkey": {
          const v = (value(p.WFInput.Value)[0] as Record<string, unknown>)[p.WFDictionaryKey];
          give(v === undefined ? [] : [v]);
          break;
        }
        case "count":
          expect(p.Input).toEqual(p.WFInput);
          give([value(p.WFInput.Value).length]);
          break;
        case "alert":
          said.push(`${p.WFAlertActionTitle}: ${words(p.WFAlertActionMessage)}`);
          break;
        case "notification":
          said.push(words(p.WFNotificationActionBody));
          break;
        case "exit":
          return "stopped";
        case "conditional":
          if (p.WFControlFlowMode === 0) {
            const x = value(p.WFInput.Variable.Value);
            const yes = p.WFCondition === 100 ? x.length > 0 : Number(x[0]) > p.WFNumberValue;
            const [other, end] = [endOf(i, [1, 2]), endOf(i, [2])];
            const r = yes ? play(i + 1, other) : other === end ? [] : play(other + 1, end);
            if (r === "stopped") return r;
            i = end;
          }
          break;
        case "repeat.each": {
          const end = endOf(i, [2]);
          const results: unknown[] = [];
          for (const item of value(p.WFInput.Value)) {
            vars.set("Repeat Item", [item]);
            const r = play(i + 1, end);
            if (r === "stopped") return r;
            results.push(...r);
          }
          out.set(steps[end]!.WFWorkflowActionParameters.UUID, results);
          i = end;
          break;
        }
        default:
          throw new Error(`don't know ${kind(steps[i]!)}`);
      }
    }
    return last;
  };
  play(0, steps.length);
  return { said, sent };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

describe("the iPhone Shortcut", () => {
  const fine = ({ method, file }: Sent): Answer => (method === "GET" ? { ok: true } : { added: `id of ${String(file)}` });

  it("sends what was shared, each on its own", () => {
    const { said, sent } = run({ shared: ["a.heic", "b.pdf", "c.jpg"], answer: fine });
    expect(sent).toEqual(["a.heic", "b.pdf", "c.jpg"].map((file) => ({ method: "POST", url: "https://receipts.example.com/api/shortcut", key: KEY, file })));
    expect(said).toEqual(["3 receipts added. We’re reading them now."]);
  });

  it("opens the camera when nothing was", () => {
    const { said, sent } = run({ answer: fine });
    expect(sent.map((x) => [x.method, x.file])).toEqual([
      ["GET", undefined],
      ["POST", "photo"],
    ]);
    expect(said).toEqual(["Receipt added. We’re reading it now."]);
  });

  it("says when the link no longer works, before the camera opens", () => {
    const { said, sent } = run({ answer: () => ({ problem: "It was turned off." }) });
    expect(sent).toHaveLength(1);
    expect(said).toEqual(["Can’t add receipts: It was turned off."]);
  });

  it("names what didn't make it, and counts the rest", () => {
    const { said } = run({ shared: ["a", "b", "c"], answer: (x) => (x.file === "b" ? { problem: "You already have that one." } : fine(x)) });
    expect(said).toEqual(["Not added: You already have that one.", "2 receipts added. We’re reading them now."]);
    expect(run({ shared: ["a"], answer: () => ({ problem: "No." }) }).said).toEqual(["Not added: No."]);
  });

  it("asks for the link when it's added, and holds no address or key itself", () => {
    const [question] = workflow.WFWorkflowImportQuestions;
    expect(kind(steps[question!.ActionIndex]!)).toBe("gettext");
    expect(steps[question!.ActionIndex]!.WFWorkflowActionParameters[question!.ParameterKey]).toBe("");
    expect(plist().replace("http://www.apple.com/DTDs/PropertyList-1.0.dtd", "")).not.toMatch(/https?:/);
  });

  it("is a well-formed file: every reference, stand-in and block fits", () => {
    const made = new Set<unknown>();
    const open: unknown[] = [];
    for (const s of steps) {
      const p = s.WFWorkflowActionParameters;
      const look = (v: unknown): void => {
        if (!v || typeof v !== "object") return;
        const o = v as Record<string, unknown>;
        if (o.Type === "ActionOutput") expect(made, kind(s)).toContain(o.OutputUUID);
        if (typeof o.string === "string") {
          const at = [...o.string].flatMap((c, i) => (c === "\uFFFC" ? [`{${i}, 1}`] : []));
          expect(Object.keys(o.attachmentsByRange as object)).toEqual(at);
        }
        Object.values(o).forEach(look);
      };
      look(p);
      if (p.WFControlFlowMode === 0) open.push(p.GroupingIdentifier);
      if (p.WFControlFlowMode === 1) expect(open.at(-1)).toBe(p.GroupingIdentifier);
      if (p.WFControlFlowMode === 2) expect(open.pop()).toBe(p.GroupingIdentifier);
      if (p.UUID) {
        expect(p.UUID).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-A[0-9A-F]{3}-[0-9A-F]{12}$/);
        expect(made).not.toContain(p.UUID);
        made.add(p.UUID);
      }
    }
    expect(open).toEqual([]);
    // After changing it: npx tsx scripts/make-shortcut.ts, and have it signed again.
    expect(readFileSync(UNSIGNED, "utf8")).toBe(plist());
  });

  it("is the one that was signed", () => {
    expect(readFileSync(`public${SHORTCUT_FILE}`).subarray(0, 4).toString()).toBe("AEA1");
    // iPhones get the signed file, so a change only reaches them once it's signed again. Then this becomes the unsigned one's new hash.
    expect(createHash("sha256").update(plist()).digest("hex")).toBe("9e2fb5ebbd470581c6761ca49262b9748058c66704682fe610d78e0c5f462f3b");
  });
});

describe("the private link", () => {
  it("gives its key back, however it was pasted", () => {
    expect(LINK).toBe(`https://receipts.example.com/api/shortcut#${KEY}`);
    for (const sent of [`Bearer ${LINK}`, `Bearer ${KEY}`, `bearer  ${LINK} `]) expect(keyFrom(sent)).toBe(KEY);
  });
  it("takes nothing else for one", () => {
    for (const sent of [null, "", "Bearer", "Bearer ", KEY, `Basic ${KEY}`, "Bearer https://receipts.example.com/api/shortcut", "Bearer https://receipts.example.com/api/shortcut#short", `Bearer ${KEY} and more`]) expect(keyFrom(sent), String(sent)).toBeNull();
  });
  it("is asked for by Apple's Shortcuts app", () => {
    expect(installLink("https://receipts.example.com")).toBe("shortcuts://import-shortcut?url=https%3A%2F%2Freceipts.example.com%2Fshortcut%2Fadd-to-receipts.shortcut&name=Add%20to%20Receipts");
  });
});
