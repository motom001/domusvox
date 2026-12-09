import { usualWidth, type ModuleKind } from "@domusvox/core";

/** Width of one module place (TE) and height of a device front, in drawing units. */
const PLACE = 18;
const HEIGHT = 90;
/** The letter printed on the test button of every RCD, in any language. */
const TEST_MARK = "T";

/** A lever as on breakers and switches: a dark grip in a recess. */
function Lever({ x, width }: { readonly x: number; readonly width: number }) {
  return (
    <g>
      <rect x={x + 2} y={36} width={width - 4} height={22} rx={2} class="face__recess" />
      <rect x={x + 3} y={38} width={width - 6} height={10} rx={1.5} class="face__lever" />
    </g>
  );
}

/** Screw terminals along the top and bottom edge, one per place. */
function Terminals({ places }: { readonly places: number }) {
  return (
    <g>
      {Array.from({ length: places }, (_, i) => (
        <g key={i}>
          <circle cx={i * PLACE + PLACE / 2} cy={8} r={3.5} class="face__screw" />
          <circle cx={i * PLACE + PLACE / 2} cy={HEIGHT - 8} r={3.5} class="face__screw" />
        </g>
      ))}
    </g>
  );
}

/** Printed text on the front, e.g. "B16" or "30 mA". */
function Print({ x, y, text }: { readonly x: number; readonly y: number; readonly text: string }) {
  return (
    <text x={x} y={y} class="face__print" text-anchor="middle">
      {text}
    </text>
  );
}

/** The test button of a residual current device, marked T. */
function TestButton({ x }: { readonly x: number }) {
  return (
    <g>
      <rect x={x - 6} y={22} width={12} height={9} rx={2} class="face__test" />
      <text x={x} y={29.5} class="face__test-text" text-anchor="middle">
        {TEST_MARK}
      </text>
    </g>
  );
}

/** What is special on the front of each kind, drawn over the plain housing. */
function Details({ kind, width }: { readonly kind: ModuleKind; readonly width: number }) {
  const w = width * PLACE;
  const mid = w / 2;
  switch (kind) {
    case "main_switch":
      return (
        <g>
          <rect x={4} y={34} width={w - 8} height={26} rx={3} class="face__recess" />
          <rect
            x={6}
            y={36}
            width={w - 12}
            height={12}
            rx={2}
            class="face__lever face__lever--red"
          />
          <Print x={mid} y={72} text="0 – I" />
        </g>
      );
    case "rcd":
      return (
        <g>
          <Lever x={0} width={PLACE * 2} />
          <TestButton x={w - PLACE} />
          <Print x={w - PLACE} y={48} text="30mA" />
          <Print x={PLACE} y={72} text="40A" />
        </g>
      );
    case "mcb":
      return (
        <g>
          <Lever x={0} width={w} />
          <Print x={mid} y={30} text="B16" />
        </g>
      );
    case "rcbo":
      return (
        <g>
          <Lever x={0} width={PLACE} />
          <TestButton x={PLACE * 1.5} />
          <Print x={PLACE / 2} y={30} text="B16" />
          <Print x={PLACE * 1.5} y={48} text="30mA" />
        </g>
      );
    case "afdd":
      return (
        <g>
          <Lever x={PLACE} width={PLACE} />
          <circle cx={PLACE / 2} cy={44} r={3} class="face__led" />
          <TestButton x={PLACE / 2} />
          <Print x={mid} y={72} text="AFDD" />
        </g>
      );
    case "surge":
      return (
        <g>
          {Array.from({ length: width }, (_, i) => (
            <g key={i}>
              <rect
                x={i * PLACE + 2}
                y={18}
                width={PLACE - 4}
                height={52}
                rx={2}
                class="face__plug"
              />
              <rect x={i * PLACE + 5} y={24} width={PLACE - 10} height={7} class="face__window" />
            </g>
          ))}
          <Print x={mid} y={80} text="SPD" />
        </g>
      );
    case "fuse":
      return (
        <g>
          <circle cx={mid} cy={45} r={8} class="face__cap" />
          <circle cx={mid} cy={45} r={3} class="face__dot" />
        </g>
      );
    case "impulse_relay":
      return (
        <g>
          <rect x={5} y={38} width={w - 10} height={8} rx={1} class="face__lever" />
          <Print x={mid} y={30} text="ES" />
        </g>
      );
    case "staircase_timer":
      return (
        <g>
          <circle cx={mid} cy={42} r={6} class="face__dial" />
          <line x1={mid} y1={42} x2={mid} y2={37} class="face__dial-hand" />
          <Print x={mid} y={62} text="min" />
        </g>
      );
    case "contactor":
      return (
        <g>
          <Print x={mid} y={34} text="A1" />
          <Print x={mid} y={46} text="A2" />
          <Print x={mid} y={62} text="2S" />
        </g>
      );
    case "transformer":
      return (
        <g>
          <Print x={mid} y={40} text="8 12" />
          <Print x={mid} y={52} text="V" />
        </g>
      );
    case "meter":
      return (
        <g>
          <rect x={8} y={26} width={w - 16} height={16} rx={2} class="face__display" />
          <Print x={mid} y={37} text="0123,4" />
          <Print x={mid} y={58} text="kWh" />
        </g>
      );
    case "actuator":
      return (
        <g>
          <circle cx={mid} cy={32} r={2.5} class="face__led" />
          <rect x={4} y={40} width={w - 8} height={7} rx={1.5} class="face__key" />
          <rect x={4} y={50} width={w - 8} height={7} rx={1.5} class="face__key" />
        </g>
      );
    case "terminals":
      return (
        <g>
          {Array.from({ length: width * 3 }, (_, i) => (
            <g key={i}>
              <rect
                x={i * 6 + 0.5}
                y={20}
                width={5}
                height={50}
                class={i % 3 === 2 ? "face__terminal face__terminal--n" : "face__terminal"}
              />
              <circle cx={i * 6 + 3} cy={30} r={1.6} class="face__screw" />
              <circle cx={i * 6 + 3} cy={60} r={1.6} class="face__screw" />
            </g>
          ))}
          <rect x={w - 16} y={40} width={14} height={9} class="face__tag" />
          <Print x={w - 9} y={47} text="X1" />
        </g>
      );
    case "busbar":
      return (
        <g>
          <rect x={2} y={24} width={mid - 3} height={40} rx={2} class="face__terminal--n" />
          <rect x={mid + 1} y={24} width={mid - 3} height={40} rx={2} class="face__terminal--pe" />
          {Array.from({ length: width }, (_, i) => (
            <circle key={i} cx={i * PLACE + PLACE / 2} cy={44} r={3} class="face__screw" />
          ))}
        </g>
      );
    case "distribution_block": {
      // One block per pole (L1, L2, L3), each with two columns of four
      // screws: the main line comes in at the top, the outlets leave below.
      const block = w / 3;
      return (
        <g>
          {[0, 1, 2].map((p) => (
            <g key={p}>
              <rect
                x={p * block + 1}
                y={4}
                width={block - 2}
                height={HEIGHT - 8}
                rx={2}
                class="face__terminal"
              />
              {[0, 1, 2, 3].map((r) =>
                [0, 1].map((c) => (
                  <circle
                    key={`${String(r)}-${String(c)}`}
                    cx={p * block + block * (c === 0 ? 0.32 : 0.68)}
                    cy={22 + r * 15}
                    r={r === 0 ? 4 : 3.2}
                    class="face__screw"
                  />
                )),
              )}
              <Print x={p * block + block / 2} y={HEIGHT - 8} text={`L${String(p + 1)}`} />
            </g>
          ))}
        </g>
      );
    }
    case "voltage_monitor":
      return (
        <g>
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={8 + i * ((w - 16) / 2)} cy={30} r={2.5} class="face__led" />
          ))}
          <Print x={mid} y={50} text="U< U>" />
          <rect x={6} y={58} width={w - 12} height={7} rx={1.5} class="face__key" />
        </g>
      );
    case "time_switch":
      return (
        <g>
          <circle cx={mid} cy={44} r={12} class="face__dial" />
          <line x1={mid} y1={44} x2={mid} y2={35} class="face__dial-hand" />
          <line x1={mid} y1={44} x2={mid + 6} y2={44} class="face__dial-hand" />
          <Print x={mid} y={70} text="24h" />
        </g>
      );
    case "dimmer":
      return (
        <g>
          <circle cx={mid} cy={42} r={9} class="face__cap" />
          <line x1={mid} y1={42} x2={mid} y2={34} class="face__dial-hand" />
          <Print x={mid} y={66} text="W" />
        </g>
      );
    case "din_socket":
      return (
        <g>
          <circle cx={mid} cy={46} r={18} class="face__recess" />
          <circle cx={mid - 7} cy={46} r={2.5} class="face__dot" />
          <circle cx={mid + 7} cy={46} r={2.5} class="face__dot" />
          <rect x={mid - 2} y={28} width={4} height={5} class="face__screw" />
          <rect x={mid - 2} y={59} width={4} height={5} class="face__screw" />
        </g>
      );
    case "power_supply":
    case "bus_power_supply":
      return (
        <g>
          <circle cx={10} cy={30} r={2.5} class="face__led" />
          <Print x={mid} y={46} text={kind === "power_supply" ? "24V DC" : "KNX 30V"} />
          {Array.from({ length: 4 }, (_, i) => (
            <rect
              key={i}
              x={6 + i * ((w - 12) / 4)}
              y={56}
              width={(w - 12) / 4 - 3}
              height={3}
              class="face__band"
            />
          ))}
        </g>
      );
    case "transfer_switch":
      return (
        <g>
          <circle cx={mid} cy={44} r={14} class="face__recess" />
          <rect
            x={mid - 3}
            y={31}
            width={6}
            height={26}
            rx={2}
            class="face__lever face__lever--red"
          />
          <Print x={mid - 20} y={48} text="I" />
          <Print x={mid} y={72} text="0" />
          <Print x={mid + 20} y={48} text="II" />
        </g>
      );
    case "ups":
      return (
        <g>
          <rect x={mid - 12} y={30} width={22} height={12} rx={2} class="face__display" />
          <rect x={mid + 10} y={34} width={3} height={4} class="face__display" />
          <circle cx={mid - 8} cy={54} r={2.5} class="face__led" />
          <circle cx={mid} cy={54} r={2.5} class="face__led" />
          <Print x={mid} y={72} text="UPS" />
        </g>
      );
    case "bus_gateway":
      return (
        <g>
          <rect x={mid - 8} y={28} width={16} height={13} rx={1} class="face__recess" />
          <rect x={mid - 4} y={38} width={8} height={3} class="face__screw" />
          <circle cx={8} cy={52} r={2.5} class="face__led" />
          <circle cx={w - 8} cy={52} r={2.5} class="face__led" />
          <Print x={mid} y={68} text="IP" />
        </g>
      );
    case "input_module":
      return (
        <g>
          {Array.from({ length: 4 }, (_, i) => (
            <circle key={i} cx={6 + i * ((w - 12) / 3)} cy={32} r={2} class="face__led" />
          ))}
          <Print x={mid} y={52} text="IN 1-4" />
        </g>
      );
    case "other":
      return <Print x={mid} y={50} text="?" />;
    case "blank":
      return null;
  }
}

/**
 * A simple drawing of a device's front as one sees it in the fuse box (#440):
 * the lever, the test button marked T, the printed rating. It helps to find
 * which part is which without knowing the words.
 */
export function DeviceFace({ kind }: { readonly kind: ModuleKind }) {
  const width = usualWidth(kind);
  const w = width * PLACE;
  return (
    <svg
      class="face"
      viewBox={`-1 -1 ${String(w + 2)} ${String(HEIGHT + 2)}`}
      width={w * 1.2}
      height={HEIGHT * 1.2}
      aria-hidden="true"
      focusable="false"
    >
      <rect x={0} y={0} width={w} height={HEIGHT} rx={2} class="face__body" />
      {kind !== "blank" && kind !== "distribution_block" && <Terminals places={width} />}
      {kind !== "distribution_block" && (
        <rect x={0} y={16} width={w} height={3} class="face__band" />
      )}
      <Details kind={kind} width={width} />
    </svg>
  );
}
