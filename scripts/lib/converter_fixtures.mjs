import fs from "node:fs";
import path from "node:path";

export const CONVERTER_FIXTURES = [
  {
    name: "basic.abc",
    content: [
      "X:1",
      "T:Equivalence Test — Արամ",
      "C:Test Composer",
      "M:4/4",
      "L:1/4",
      "K:Dm",
      "|: D E F G | A B c d | e f g a | d4 :|",
      "",
    ].join("\n"),
    abc2xmlArgs: [],
  },
  {
    name: "microtones.abc",
    content: [
      "X:1",
      "T:Microtones",
      "M:4/4",
      "L:1/4",
      "K:D",
      "^/2c _/2d =c ^c |",
      "",
    ].join("\n"),
    abc2xmlArgs: ["--mus53"],
  },
  {
    name: "crlf.abc",
    content: [
      "X:1",
      "T:CRLF Tune",
      "M:3/4",
      "L:1/8",
      "K:G",
      "GAB cde | fga gfe |",
      "",
    ].join("\r\n"),
    abc2xmlArgs: [],
  },
  {
    name: "overlay.abc",
    content: [
      "X:1",
      "T:Overlay measures",
      "M:4/4",
      "L:1/4",
      "K:C",
      "C D E F | G A B c |",
      "& E G c e | & G c e g |",
      "",
    ].join("\n"),
    abc2xmlArgs: [],
  },
  {
    name: "multitune.abc",
    content: [
      "X:1",
      "T:First",
      "M:4/4",
      "L:1/4",
      "K:C",
      "C D E F | G A B c |",
      "",
      "X:2",
      "T:Second",
      "M:6/8",
      "L:1/8",
      "K:F",
      "FGA Bcd | cBA GFE |",
      "",
    ].join("\n"),
    abc2xmlArgs: [],
  },
];

export function writeFixtures(root) {
  fs.mkdirSync(root, { recursive: true });
  for (const fixture of CONVERTER_FIXTURES) {
    fs.writeFileSync(path.join(root, fixture.name), fixture.content);
  }
}
