import { createHash } from "node:crypto";
import { SHORTCUT_FILE, SHORTCUT_NAME } from "./link";

/**
 * The iPhone Shortcut that adds receipts from the share sheet, or with
 * the camera when nothing was shared (from the Action button, say). It holds
 * no address and no key: iOS asks for someone's link when they add it.
 *
 * After a change it has to be signed again: scripts/make-shortcut.ts says how.
 */

type Plist = string | number | boolean | Plist[] | { [key: string]: Plist };
type Ref = { [key: string]: Plist };
interface Action {
  WFWorkflowActionIdentifier: string;
  WFWorkflowActionParameters: { [key: string]: Plist };
}

/** The same id for the same name every time, so building it again changes nothing. */
const id = (name: string) => {
  const h = createHash("sha256").update(`add-to-receipts ${name}`).digest("hex").toUpperCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-A${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** What an earlier action gave back. `label` is what the Shortcuts app calls it. */
const from = (name: string, label: string): Ref => ({ Type: "ActionOutput", OutputUUID: id(name), OutputName: label });
const variable = (name: string): Ref => ({ Type: "Variable", VariableName: name });
const SHARED: Ref = { Type: "ExtensionInput" };

const just = (ref: Ref) => ({ Value: ref, WFSerializationType: "WFTextTokenAttachment" });
/** Text with things filled in: each takes the place of one stand-in character. */
const text = (...parts: (string | Ref)[]) => {
  let string = "";
  const attachmentsByRange: { [range: string]: Plist } = {};
  for (const p of parts) {
    if (typeof p !== "string") attachmentsByRange[`{${string.length}, 1}`] = p;
    string += typeof p === "string" ? p : "\uFFFC";
  }
  return { Value: { string, attachmentsByRange }, WFSerializationType: "WFTextTokenString" };
};
const fields = (...items: { [key: string]: Plist }[]) => ({ Value: { WFDictionaryFieldValueItems: items }, WFSerializationType: "WFDictionaryFieldValue" });

const act = (kind: string, params: { [key: string]: Plist } = {}): Action => ({ WFWorkflowActionIdentifier: `is.workflow.actions.${kind}`, WFWorkflowActionParameters: params });
const HAS_ANY_VALUE = 100;
const MORE_THAN = 2;
const when = (name: string, ref: Ref, condition: { [key: string]: Plist }, yes: Action[], no: Action[] = []): Action[] => {
  const part = (mode: number, params: { [key: string]: Plist } = {}) => act("conditional", { GroupingIdentifier: id(name), WFControlFlowMode: mode, ...params });
  return [part(0, { WFInput: { Type: "Variable", Variable: just(ref) }, ...condition }), ...yes, ...(no.length ? [part(1), ...no] : []), part(2, { UUID: id(`${name} end`) })];
};

const LINK = from("link", "Text");
/** The link is both where to send and the key: what's after its # never leaves with an address, only in this header. */
const ask = (name: string, params: { [key: string]: Plist }) => [
  act("downloadurl", {
    UUID: id(name),
    WFURL: text(LINK),
    ShowHeaders: true,
    WFHTTPHeaders: fields({ WFItemType: 0, WFKey: text("Authorization"), WFValue: text("Bearer ", LINK) }),
    ...params,
  }),
  act("detect.dictionary", { UUID: id(`${name} answer`), WFInput: just(from(name, "Contents of URL")) }),
];
const read = (name: string, key: string, of: string) => act("getvalueforkey", { UUID: id(name), WFGetDictionaryValueType: "Value", WFDictionaryKey: key, WFInput: just(from(`${of} answer`, "Dictionary")) });
/** Has to be tapped away, so it isn't missed. */
const complain = (title: string, problem: string) => act("alert", { WFAlertActionTitle: title, WFAlertActionMessage: text(from(problem, "Dictionary Value")), WFAlertActionCancelButtonShown: false });
const tell = (...body: (string | Ref)[]) => act("notification", { WFNotificationActionTitle: "Receipts", WFNotificationActionBody: text(...body), WFNotificationActionSound: false });

const RECEIPTS = "Receipts";
const ADDED = from("how many", "Count");

const actions: Action[] = [
  act("gettext", { UUID: id("link"), WFTextActionText: "" }),
  ...when(
    "was anything shared",
    SHARED,
    { WFCondition: HAS_ANY_VALUE },
    [act("setvariable", { WFVariableName: RECEIPTS, WFInput: just(SHARED) })],
    [
      // No connection, or a link that's been turned off: better to hear it before taking the photo.
      ...ask("hello", { WFHTTPMethod: "GET" }),
      read("hello problem", "problem", "hello"),
      ...when("hello went wrong", from("hello problem", "Dictionary Value"), { WFCondition: HAS_ANY_VALUE }, [complain("Can’t add receipts", "hello problem"), act("exit")]),
      act("takephoto", { UUID: id("photo"), WFPhotoCount: 1, WFCameraCaptureShowPreview: true, WFCameraCaptureDevice: "Back" }),
      act("setvariable", { WFVariableName: RECEIPTS, WFInput: just(from("photo", "Photo")) }),
    ],
  ),
  act("repeat.each", { GroupingIdentifier: id("each"), WFControlFlowMode: 0, WFInput: just(variable(RECEIPTS)) }),
  ...ask("send", {
    WFHTTPMethod: "POST",
    WFHTTPBodyType: "Form",
    WFFormValues: fields({ WFItemType: 5, WFKey: text("file"), WFValue: { Value: just(variable("Repeat Item")), WFSerializationType: "WFTokenAttachmentParameterState" } }),
  }),
  read("send problem", "problem", "send"),
  ...when("send went wrong", from("send problem", "Dictionary Value"), { WFCondition: HAS_ANY_VALUE }, [complain("Not added", "send problem")]),
  // Last in the loop, so its results are the receipts that made it.
  read("added", "added", "send"),
  act("repeat.each", { GroupingIdentifier: id("each"), WFControlFlowMode: 2, UUID: id("each end") }),
  act("count", { UUID: id("how many"), WFCountType: "Items", Input: just(from("each end", "Repeat Results")), WFInput: just(from("each end", "Repeat Results")) }),
  ...when("more than one", ADDED, { WFCondition: MORE_THAN, WFNumberValue: 1 }, [tell(ADDED, " receipts added. We’re reading them now.")], when("any at all", ADDED, { WFCondition: MORE_THAN, WFNumberValue: 0 }, [tell("Receipt added. We’re reading it now.")])),
];

export const workflow = {
  WFWorkflowName: SHORTCUT_NAME,
  WFWorkflowActions: actions as unknown as Plist[],
  WFWorkflowClientVersion: "3218.0.4.100",
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: "900",
  WFWorkflowIcon: { WFWorkflowIconGlyphNumber: 59395, WFWorkflowIconStartColor: 463140863 }, // a dollar sign, in blue
  WFWorkflowImportQuestions: [{ ActionIndex: 0, Category: "Parameter", ParameterKey: "WFTextActionText", DefaultValue: "", Text: "Paste your private link. It’s in Receipts, under Settings, then iPhone Shortcut." }],
  // On the share sheet, for photos and PDFs.
  WFWorkflowTypes: ["ActionExtension"],
  WFWorkflowInputContentItemClasses: ["WFImageContentItem", "WFPDFContentItem"],
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowHasShortcutInputVariables: true,
  WFWorkflowHasOutputFallback: false,
} satisfies { [key: string]: Plist };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function xml(v: Plist, pad = ""): string {
  if (typeof v === "string") return `${pad}<string>${escape(v)}</string>`;
  if (typeof v === "number") return `${pad}<integer>${v}</integer>`;
  if (typeof v === "boolean") return `${pad}<${v}/>`;
  if (Array.isArray(v)) return v.length ? `${pad}<array>\n${v.map((x) => xml(x, `${pad}\t`)).join("\n")}\n${pad}</array>` : `${pad}<array/>`;
  const keys = Object.keys(v);
  return keys.length ? `${pad}<dict>\n${keys.map((k) => `${pad}\t<key>${escape(k)}</key>\n${xml(v[k]!, `${pad}\t`)}`).join("\n")}\n${pad}</dict>` : `${pad}<dict/>`;
}
export const plist = () => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${xml(workflow)}\n</plist>\n`;

export const UNSIGNED = `public${SHORTCUT_FILE.replace(/[^/]+$/, "unsigned.shortcut")}`;
