"use client";

import React from "react";
import { Document, Page, Text, View, Image, Font } from "@react-pdf/renderer";

// Ministry of Finance form NL01 (neelan or disposal), laid out from the
// template's own sheet: A4 landscape, its column widths and row heights
// (C:\…\NL01.xlsx), centred as the sheet prints. Thaana is Faruma, the
// sheet's font; Latin-only values print in Times, as Excel prints them.

Font.register({ family: "Faruma", src: "/fonts/Faruma.ttf" });

const DV = "Faruma";
const LATIN = "Times-Roman";
const THIN = 0.75;
const HAIR = 0.35;

// Column widths A…S in pt, from the sheet (Calibri 11 widths).
const W = [48, 21, 27.75, 13.5, 54, 27.75, 15, 40.5, 64.5, 48, 63.75, 46.5, 46.5, 46.5, 46.5, 48.75, 38.25, 27.75, 24];
const [A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S] = W.map((_, i) => i);
/** Width of columns c1…c2 inclusive. */
const span = (c1: number, c2: number) => W.slice(c1, c2 + 1).reduce((s, w) => s + w, 0);
/** Left edge of column c, from the sheet's left. */
const at = (c: number) => span(0, c - 1);
const SHEET_W = span(A, S);
const PAGE_W = 841.89;
const MARGIN_X = (PAGE_W - SHEET_W) / 2;

// Row heights of the fixed parts, in pt.
const ROWS_1_12 = [29.25, 21, 20.25, 21, 21, 21, 25.5, 18.75, 18.75, 18.75, 18.75, 18.75];
const top = (row: number) => ROWS_1_12.slice(0, row - 1).reduce((s, h) => s + h, 0);
const HEADER_H = top(13);
const ITEM_MIN = 18.6;

const TITLE_FILL = "#BDD7EE"; // accent1, tint 0.6
const HEAD_FILL = "#D6DCE4"; // dk2, tint 0.8
const PERMIT_FILL = "#00B0F0";

const isThaana = (s: string) => /[ހ-޿]/.test(s);

// Times widths (em) for the characters Latin values use, so a long inventory
// number shrinks to fit its cell instead of running over the border.
const timesWidth = (s: string) =>
  [...s].reduce((w, ch) => w + (/[0-9]/.test(ch) ? 0.5 : /[-.,:/ ]/.test(ch) ? 0.3 : /[A-Z]/.test(ch) ? 0.68 : 0.47), 0);
const money = (n: number | null) =>
  n == null ? "" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface NeelanPdfSigner {
  nameDv: string;
  designationDv: string;
  /** Dhivehi date, once signed. */
  date: string | null;
  /** `data:` URL, once signed. */
  signature: string | null;
}

export interface NeelanPdfData {
  num: string;
  lotNumber: string | null;
  ministryDv: string;
  businessArea: string;
  items: {
    nameDv: string;
    reason: string;
    inventoryNo: string;
    sapNo: string;
    assetCode: string;
    value: number | null;
    usageDv: string;
  }[];
  prepared: NeelanPdfSigner;
  checked: NeelanPdfSigner;
  sent: NeelanPdfSigner;
  fe: { nameDv: string; designationDv: string };
  /** Our office stamp, once the form is sent for neelan. */
  stamp: string | null;
}

type Align = "left" | "right" | "center";

/**
 * One line or wrapped block of text in a box of known width. Thaana goes in
 * Faruma, right to left; anything else in Times. Faruma has no bold, so bold
 * is Excel's faux bold: the glyphs drawn twice, a hair apart.
 */
function Txt({
  children,
  width,
  align = "right",
  size = 10,
  bold = false,
  color = "#000",
  latin,
}: {
  children: string;
  width: number;
  align?: Align;
  size?: number;
  bold?: boolean;
  color?: string;
  latin?: boolean;
}) {
  const thaana = latin === undefined ? isThaana(children) : !latin;
  const latinSize = Math.min(size + 1, width / Math.max(timesWidth(children), 1));
  const style = {
    width,
    fontFamily: thaana ? DV : LATIN,
    fontSize: thaana ? size : latinSize,
    lineHeight: thaana ? 1.3 : 1.15,
    textAlign: align,
    direction: thaana ? ("rtl" as const) : ("ltr" as const),
    color,
  };
  if (!bold) return <Text style={style}>{children}</Text>;
  return (
    <View style={{ width, position: "relative" }}>
      <Text style={style}>{children}</Text>
      <Text style={[style, { position: "absolute", left: -0.35, top: 0 }]}>{children}</Text>
    </View>
  );
}

// An absolutely placed box (left/top from the sheet's top left) with its
// text centred vertically.
function Box({
  left,
  top: y,
  width,
  height,
  align = "right",
  pad = 2,
  children,
  ...text
}: {
  left: number;
  top: number;
  width: number;
  height: number;
  align?: Align;
  pad?: number;
  children: string;
  size?: number;
  bold?: boolean;
  color?: string;
  latin?: boolean;
}) {
  return (
    <View
      style={{
        position: "absolute",
        left: left + pad,
        top: y,
        width: width - 2 * pad,
        height,
        justifyContent: "center",
      }}
    >
      <Txt width={width - 2 * pad} align={align} {...text}>
        {children}
      </Txt>
    </View>
  );
}

const border = (sides: { l?: number; r?: number; t?: number; b?: number }) => ({
  borderLeftWidth: sides.l ?? 0,
  borderRightWidth: sides.r ?? 0,
  borderTopWidth: sides.t ?? 0,
  borderBottomWidth: sides.b ?? 0,
  borderColor: "#000",
  borderStyle: "solid" as const,
});

// A table cell in the flow: fixed width, text centred vertically.
function Cell({
  width,
  children,
  align = "right",
  size = 10,
  bold,
  fill,
  sides,
  minHeight,
  height,
}: {
  width: number;
  children?: string | null;
  align?: Align;
  size?: number;
  bold?: boolean;
  fill?: string;
  sides: { l?: number; r?: number; t?: number; b?: number };
  minHeight?: number;
  height?: number;
}) {
  const inner = width - 4 - (sides.l ?? 0) - (sides.r ?? 0);
  return (
    <View
      style={{
        width,
        minHeight,
        height,
        justifyContent: "center",
        paddingHorizontal: 2,
        paddingVertical: 1,
        backgroundColor: fill,
        ...border(sides),
      }}
    >
      {children ? (
        <Txt width={inner} align={align} size={size} bold={bold}>
          {children}
        </Txt>
      ) : null}
    </View>
  );
}

// The item table's merged columns, right to left as the form reads.
const COLS = {
  reason: span(A, D),
  usage: span(E, G),
  value: span(H, I),
  item: span(J, K),
  code: span(L, M),
  sap: span(N, O),
  inventory: span(P, R),
  no: W[S],
};

// Each signatory block: its value columns, then its label column.
const BLOCKS = {
  sent: { value: span(A, D), label: W[E] },
  fe: { value: span(F, H), label: W[I] },
  checked: { value: span(J, M), label: W[N] },
  prepared: { value: span(O, R), label: W[S] },
};

const SIGN_ROWS = { header: 36, signature: 44.45, name: 19.15, designation: 35.45, date: 19.15, stamp: 69.75 };

function SignBlock({
  block,
  signer,
  valueAlign,
  labelAlign,
  last,
}: {
  block: { value: number; label: number };
  signer: { nameDv: string; designationDv: string; date: string | null; signature: string | null };
  valueAlign: Align;
  labelAlign: Align;
  last?: boolean;
}) {
  const row = (key: keyof typeof SIGN_ROWS, label: string, value: React.ReactNode, b = HAIR, t = HAIR) => (
    <View style={{ flexDirection: "row", height: SIGN_ROWS[key] }}>
      <View
        style={{
          width: block.value,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: 2,
          ...border({ l: THIN, t, b }),
        }}
      >
        {value}
      </View>
      <Cell width={block.label} align={labelAlign} size={11} sides={{ l: THIN, r: last ? THIN : 0, t, b }} height={SIGN_ROWS[key]}>
        {label}
      </Cell>
    </View>
  );
  const text = (s: string) =>
    s ? (
      <Txt width={block.value - 4} align={valueAlign} size={11}>
        {s}
      </Txt>
    ) : null;
  return (
    <View style={{ width: block.value + block.label }}>
      {row(
        "signature",
        "ސޮއި",
        signer.signature ? (
          // eslint-disable-next-line jsx-a11y/alt-text
          <Image src={signer.signature} style={{ width: block.value - 8, height: SIGN_ROWS.signature - 6, objectFit: "contain" }} />
        ) : null,
        HAIR,
        THIN,
      )}
      {row("name", "ނަން", text(signer.nameDv))}
      {row("designation", "މަޤާމް", text(signer.designationDv))}
      {row("date", "ތާރީޚް", signer.date ? text(signer.date) : null, THIN)}
    </View>
  );
}

// `imageBase` is where /bismi.png and /emblem.png are served from: the site
// root in the browser, a folder when rendered in Node.
export function NeelanPdf({ data, imageBase = "" }: { data: NeelanPdfData; imageBase?: string }) {
  const signHeader = (width: number, label: string, sides: { l?: number; r?: number; t?: number; b?: number }) => (
    <Cell width={width} align="center" size={11} bold sides={sides} height={SIGN_ROWS.header}>
      {label}
    </Cell>
  );

  return (
    <Document title={`NL01 ${data.num}`} author="National Archives of Maldives">
      <Page
        size="A4"
        orientation="landscape"
        style={{ paddingTop: 36, paddingBottom: 24, paddingLeft: MARGIN_X, paddingRight: MARGIN_X, backgroundColor: "#fff" }}
      >
        {/* Rows 1–12: Bismillah, emblem, form code, ministry, title, office details */}
        <View style={{ height: HEADER_H, position: "relative" }} wrap={false}>
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image src={`${imageBase}/bismi.png`} style={{ position: "absolute", left: SHEET_W / 2 - 18, top: 8, width: 36, height: 11.6 }} />
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image src={`${imageBase}/emblem.png`} style={{ position: "absolute", left: at(J) + 45.8, top: 26.15, width: 36.6, height: 35.3, objectFit: "contain" }} />
          {/* The template's "Schedule 1" text box. */}
          <View
            style={{
              position: "absolute",
              left: at(B) + 20.07,
              top: 2.3,
              width: 59.7,
              height: 31.8,
              borderWidth: 0.5,
              borderColor: "#92D050",
              justifyContent: "flex-start",
              paddingTop: 3.6,
              paddingHorizontal: 7.2,
            }}
          >
            <Txt width={59.7 - 14.4} align="right" size={12} color="#808080">
              ޖަދުވަލު 1
            </Txt>
          </View>
          <Box left={0} top={top(2)} width={span(A, E)} height={ROWS_1_12[1]} align="left" size={11}>
            ފޯމު:NL01
          </Box>
          <Box left={0} top={top(4)} width={SHEET_W} height={ROWS_1_12[3]} align="center" size={11} bold>
            {data.ministryDv}
          </Box>
          <View
            style={{ position: "absolute", left: 0, top: top(7), width: SHEET_W, height: ROWS_1_12[6], backgroundColor: TITLE_FILL }}
          />
          <Box left={0} top={top(7)} width={SHEET_W} height={ROWS_1_12[6]} align="center" size={14} bold>
            ނީލަން ކިޔުމަށް ނުވަތަ  ނައްތައިލުމަށް ހުށަހަޅާ ދައުލަތުގެ މުދަލާބެހޭ ފޯމް
          </Box>

          <Box left={at(Q)} top={top(9)} width={span(Q, S)} height={ROWS_1_12[8]}>
            އޮފީހުގެ ނަން:
          </Box>
          <Box left={0} top={top(9)} width={span(A, P)} height={ROWS_1_12[8]}>
            ދިވެހިރާއްޖޭގެ ޤައުމީ އަރުޝީފު
          </Box>
          <Box left={at(Q)} top={top(10)} width={span(Q, S)} height={ROWS_1_12[9]}>
            ބިޒްނަސް އޭރިޔާ:
          </Box>
          <Box left={at(F)} top={top(10)} width={span(F, P)} height={ROWS_1_12[9]} latin>
            {data.businessArea}
          </Box>
          <Box left={at(C)} top={top(10)} width={span(C, E)} height={ROWS_1_12[9]}>
            ފޯމް ނަމްބަރު:
          </Box>
          <Box left={0} top={top(10)} width={span(A, B) + 30} height={ROWS_1_12[9]} pad={0} latin>
            {data.num}
          </Box>
          <Box left={at(Q)} top={top(11)} width={span(Q, S)} height={ROWS_1_12[10]}>
            ލޮޓު ނަންބަރު:
          </Box>
          <Box left={0} top={top(11)} width={span(A, P)} height={ROWS_1_12[10]}>
            {data.lotNumber ?? ""}
          </Box>
        </View>

        {/* Rows 13–14: the item table's heading */}
        <View style={{ flexDirection: "row" }} wrap={false}>
          {(
            [
              [COLS.reason, "ނީލަން ކިއުމަށް ނުވަތަ ނައްތާލުމަށް ހުށަހަޅާ ސަބަބު "],
              [COLS.usage, "މުދައު ބޭނުންކުރެވުނު މުއްދަތު"],
              [COLS.value, "މުދަލުގެ އަގު"],
              [COLS.item, "ތަކެތީގެ ބާވަތް"],
              [COLS.code, "އެސެޓް ކޯޑް"],
            ] as const
          ).map(([width, label]) => (
            <Cell key={label} width={width} align="center" bold fill={HEAD_FILL} sides={{ l: THIN, t: THIN }} height={44.1}>
              {label}
            </Cell>
          ))}
          <View style={{ width: COLS.sap, height: 44.1, backgroundColor: HEAD_FILL, ...border({ l: THIN, t: THIN }) }}>
            <View style={{ height: 16.5, justifyContent: "center", paddingHorizontal: 2 }}>
              <Txt width={COLS.sap - 4.75} align="center" bold>
                އެސެޓް ނަންބަރު
              </Txt>
            </View>
            <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 2 }}>
              <Txt width={COLS.sap - 4.75} align="center" bold>
                (އެސް.އޭ.ޕީ ސިސްޓަމް)
              </Txt>
            </View>
          </View>
          <Cell width={COLS.inventory} align="center" bold fill={HEAD_FILL} sides={{ l: THIN, t: THIN }} height={44.1}>
            އިންވެންޓްރީ ނަންބަރު
          </Cell>
          <Cell width={COLS.no} align="center" bold fill={HEAD_FILL} sides={{ l: THIN, r: THIN, t: THIN }} height={44.1}>
            #
          </Cell>
        </View>

        {/* One row per asset; a long list runs on to the next page */}
        {data.items.map((it, i) => {
          // Every row has both lines, overlapping its neighbour's, so a page
          // that starts or ends mid-list is still closed.
          const sides = { l: THIN, t: i === 0 ? THIN : HAIR };
          const b = i === data.items.length - 1 ? THIN : HAIR;
          return (
            <View key={i} style={{ flexDirection: "row", marginTop: i === 0 ? 0 : -HAIR }} wrap={false}>
              <Cell width={COLS.reason} sides={{ ...sides, b }} minHeight={ITEM_MIN}>{it.reason}</Cell>
              <Cell width={COLS.usage} sides={{ ...sides, b }} minHeight={ITEM_MIN}>{it.usageDv}</Cell>
              <Cell width={COLS.value} sides={{ ...sides, b }} minHeight={ITEM_MIN}>{money(it.value) || "އެގެން ނެތް"}</Cell>
              <Cell width={COLS.item} sides={{ ...sides, b }} minHeight={ITEM_MIN}>{it.nameDv}</Cell>
              <Cell width={COLS.code} sides={{ ...sides, b }} minHeight={ITEM_MIN}>{it.assetCode}</Cell>
              <Cell width={COLS.sap} sides={{ ...sides, b }} minHeight={ITEM_MIN}>{it.sapNo}</Cell>
              <Cell width={COLS.inventory} align="center" sides={{ ...sides, b }} minHeight={ITEM_MIN}>{it.inventoryNo}</Cell>
              <Cell width={COLS.no} align="center" sides={{ ...sides, r: THIN, b }} minHeight={ITEM_MIN}>{String(i + 1)}</Cell>
            </View>
          );
        })}

        {/* Rows 60–68: approval and sign-off, kept on one page */}
        <View wrap={false}>
          <Cell width={SHEET_W} align="center" size={12} bold fill={PERMIT_FILL} sides={{ l: THIN, r: THIN, t: THIN }} height={21.75}>
            ނީލަން ކިޔުމަށް ނުވަތަ ނައްތައިލުމަށް ހުއްދަދިނުން
          </Cell>
          <View style={{ flexDirection: "row" }}>
            {signHeader(BLOCKS.sent.value + BLOCKS.sent.label, "ތަކެތި ނީލަމަށް ނުވަތަ ނައްތާލުމަށް ފޮނުވި", { l: THIN, t: THIN })}
            {signHeader(BLOCKS.fe.value + BLOCKS.fe.label, "ތަކެތި ބަދަލުކުރުމަށް ހުއްދަ ދެއްވި", { l: THIN, t: THIN })}
            {signHeader(BLOCKS.checked.value + BLOCKS.checked.label, " ޗެކުކުރި މުވައްޒަފުގެ", { l: THIN, t: THIN })}
            {signHeader(BLOCKS.prepared.value + BLOCKS.prepared.label, "ތައްޔާރުކުރި މުވައްޒަފުގެ", { l: THIN, r: THIN, t: THIN })}
          </View>
          <View style={{ flexDirection: "row" }}>
            <SignBlock block={BLOCKS.sent} signer={data.sent} valueAlign="right" labelAlign="right" />
            <SignBlock
              block={BLOCKS.fe}
              signer={{ ...data.fe, date: null, signature: null }}
              valueAlign="center"
              labelAlign="center"
            />
            <SignBlock block={BLOCKS.checked} signer={data.checked} valueAlign="right" labelAlign="right" />
            <SignBlock block={BLOCKS.prepared} signer={data.prepared} valueAlign="right" labelAlign="right" last />
          </View>
          {/* Office stamps: ours under "sent for neelan by"; the FE's is stamped on paper. */}
          <View style={{ flexDirection: "row", height: SIGN_ROWS.stamp }}>
            <View style={{ width: BLOCKS.sent.value, alignItems: "center", justifyContent: "center", ...border({ l: THIN, b: THIN }) }}>
              {data.stamp && (
                // eslint-disable-next-line jsx-a11y/alt-text
                <Image src={data.stamp} style={{ width: BLOCKS.sent.value - 6, height: SIGN_ROWS.stamp - 6, objectFit: "contain" }} />
              )}
            </View>
            <Cell width={BLOCKS.sent.label} size={8} sides={{ l: THIN, b: THIN }} height={SIGN_ROWS.stamp}>
              އޮފީސް ސްޓޭމްޕް
            </Cell>
            <View style={{ width: BLOCKS.fe.value, ...border({ l: THIN, b: THIN }) }} />
            <Cell width={BLOCKS.fe.label} size={8} sides={{ l: THIN, r: THIN, b: THIN }} height={SIGN_ROWS.stamp}>
              އޮފީސް ސްޓޭމްޕް
            </Cell>
          </View>
          <View style={{ marginTop: 2 }}>
            <Txt width={SHEET_W} align="right" color="#C00000">
              * އެސެޓް ނަންބަރު (އެސް.އޭ.ޕީ ސިސްޓަމް): އެ ކޮލަމުގައި ލިޔާނީ ދައުލަތުގެ އެސް.އޭ.ޕީ ސިސްޓަމުގައި އެ އެސެޓަކަށް ދީފައިވާ ނަންބަރެވެ.
            </Txt>
            <Txt width={SHEET_W} align="right" color="#C00000">
              {'* މަޢުލޫމާތު އެގެތްނެތް ނަމަ "އެގެތްނެތް" ލިޔުމަށް. މި ފޯމް ފުރުމަށް ފަހު ނީލަން ޕޯޓަލް އަށް މުދަލުގެ މައުލޫމާތު އެންޓަރ ކުރުން '}
            </Txt>
          </View>
        </View>
      </Page>
    </Document>
  );
}
