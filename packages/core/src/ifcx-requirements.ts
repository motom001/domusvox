/**
 * What a house model must contain, in the spirit of IDS (Information
 * Delivery Specification, buildingSMART): for elements of an IFC class, the
 * attributes that must be there (#346). Partners such as the floor plan
 * editor, laserlog or a scan import can get their own requirement list:
 * what a returned model has to carry.
 *
 * A real IDS file (XML) can be read into this form later; the check itself
 * stays the same.
 */
import { walk, type ComposedNode } from "./ifcx.ts";

export interface Requirement {
  /** IFC class the requirement applies to, e.g. "IfcWall". */
  readonly ifcClass: string;
  /** Attribute ids every such element must have. */
  readonly attributes: readonly string[];
  /** Why, in plain words; shown with a finding. */
  readonly because: string;
}

/** What DomusVox needs to show and check a house. */
export const DOMUSVOX_REQUIREMENTS: readonly Requirement[] = [
  {
    ifcClass: "IfcBuildingStorey",
    attributes: ["bsi::ifc::prop::Name"],
    because: "storeys are chosen by name",
  },
  {
    ifcClass: "IfcSpace",
    attributes: ["bsi::ifc::prop::Name", "domusvox::room", "domusvox::origin"],
    because: "rooms are named, have a use and say where their size comes from",
  },
  {
    ifcClass: "IfcWall",
    attributes: [
      "bsi::ifc::prop::Width",
      "bsi::ifc::prop::Height",
      "domusvox::origin",
      "domusvox::fingerprint",
    ],
    because: "walls are drawn from axis, width and height and compared on return",
  },
  {
    ifcClass: "IfcDoor",
    attributes: ["bsi::ifc::prop::Width", "bsi::ifc::prop::Height"],
    because: "doors are drawn and checked by their size",
  },
  {
    ifcClass: "IfcWindow",
    attributes: ["bsi::ifc::prop::Width", "bsi::ifc::prop::Height"],
    because: "windows are drawn and checked by their size",
  },
];

export interface RequirementFinding {
  /** Names from the root to the element, e.g. "Site/Building/Storey_ground". */
  readonly where: string;
  readonly ifcClass: string;
  readonly missing: readonly string[];
  readonly because: string;
}

const classOf = (node: ComposedNode): string | undefined => {
  const value = node.attributes["bsi::ifc::class"] as { code?: unknown } | undefined;
  return typeof value?.code === "string" ? value.code : undefined;
};

/** Elements in the composed trees that miss a required attribute. */
export function requirementFindings(
  trees: readonly ComposedNode[],
  requirements: readonly Requirement[] = DOMUSVOX_REQUIREMENTS,
): RequirementFinding[] {
  const findings: RequirementFinding[] = [];
  for (const tree of trees) {
    for (const { node, names } of walk(tree)) {
      const ifcClass = classOf(node);
      if (!ifcClass) continue;
      for (const requirement of requirements.filter((r) => r.ifcClass === ifcClass)) {
        const missing = requirement.attributes.filter((id) => node.attributes[id] === undefined);
        if (missing.length > 0) {
          findings.push({
            where: names.join("/"),
            ifcClass,
            missing,
            because: requirement.because,
          });
        }
      }
    }
  }
  return findings;
}
