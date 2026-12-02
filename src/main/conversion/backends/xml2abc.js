const fs = require("fs");
const path = require("path");
const { ConversionError, withTempDir, findFirstFileByExt } = require("../utils");
const { runConverter } = require("../converters");
const { extractMxlXmlText } = require("../mxl");

async function extractMxlToXml({ inputPath, workDir }) {
  let buffer;
  try {
    buffer = await fs.promises.readFile(inputPath);
  } catch (error) {
    throw new ConversionError(
      "Unable to extract .mxl file.",
      error && error.message ? error.message : String(error),
      "MXL_EXTRACT_FAILED"
    );
  }
  const { xmlText } = extractMxlXmlText(buffer);
  const xmlPath = path.join(workDir, "input.musicxml");
  await fs.promises.writeFile(xmlPath, xmlText, "utf8");
  return xmlPath;
}

async function convertMusicXmlToAbc({ converterPath, inputPath, extraArgs = [] }) {
  if (!inputPath) {
    throw new ConversionError(
      "No input file selected.",
      "Choose a MusicXML file to import.",
      "NO_INPUT"
    );
  }

  return withTempDir(async (dir) => {
    const ext = path.extname(inputPath) || ".xml";
    const tempInput = path.join(dir, `input${ext}`);
    await fs.promises.copyFile(inputPath, tempInput);
    let xmlInputPath = tempInput;
    if (ext.toLowerCase() === ".mxl") {
      xmlInputPath = await extractMxlToXml({ inputPath: tempInput, workDir: dir });
    }

    const { stdout, stderr } = await runConverter({
      converterPath,
      args: [...extraArgs, xmlInputPath],
      cwd: path.dirname(converterPath),
    });

    let abcText = stdout;
    if (!abcText) {
      const abcPath = await findFirstFileByExt(dir, [".abc"]);
      if (abcPath) abcText = await fs.promises.readFile(abcPath, "utf8");
    }

    if (!abcText) {
      throw new ConversionError(
        "No ABC output produced.",
        "The converter did not return ABC output.",
        "NO_OUTPUT"
      );
    }

    return { abcText, warnings: stderr || undefined };
  });
}

module.exports = { convertMusicXmlToAbc, extractMxlToXml };
