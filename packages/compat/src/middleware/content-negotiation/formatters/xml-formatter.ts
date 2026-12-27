import {
  IContentFormatter,
  XmlFormatOptions,
} from "../../interfaces/content-negotiation.interface.js";

/** The characters that can begin an XML name, and those that can follow. */
const NAME_START =
  ":A-Z_a-z\\u{C0}-\\u{D6}\\u{D8}-\\u{F6}\\u{F8}-\\u{2FF}\\u{370}-\\u{37D}\\u{37F}-\\u{1FFF}\\u{200C}-\\u{200D}\\u{2070}-\\u{218F}\\u{2C00}-\\u{2FEF}\\u{3001}-\\u{D7FF}\\u{F900}-\\u{FDCF}\\u{FDF0}-\\u{FFFD}\\u{10000}-\\u{EFFFF}";
const NAME_CHAR = `\\u{300}-\\u{36F}\\u{B7}\\u{203F}-\\u{2040}\\-.0-9${NAME_START}`;
const VALID_NAME = new RegExp(`^[${NAME_START}][${NAME_CHAR}]*$`, "u");
const STARTS_NAME = new RegExp(`^[${NAME_START}]`, "u");
const NOT_IN_NAME = new RegExp(`[^${NAME_CHAR}]`, "gu");

/**
 * A valid XML name for an element or an attribute: `unit price` becomes
 * `unit_price`, `2nd` becomes `_2nd`. A name that is valid stays as it is.
 */
function xmlName(name: string): string {
  if (VALID_NAME.test(name)) return name;
  const replaced = name.replace(NOT_IN_NAME, "_");
  return STARTS_NAME.test(replaced) ? replaced : `_${replaced}`;
}

/**
 * XML formatter for content negotiation.
 * Formats data as XML with configurable options.
 */
export class XmlFormatter implements IContentFormatter {
  private options: XmlFormatOptions;

  constructor(options: XmlFormatOptions = {}) {
    this.options = {
      rootElement: "root",
      itemElement: "item",
      prettyPrint: false,
      xmlDeclaration: true,
      ...options,
    };
  }

  canFormat(contentType: string): boolean {
    return (
      contentType === "application/xml" ||
      contentType === "text/xml" ||
      contentType === "application/*" ||
      contentType === "*/*"
    );
  }

  format<T>(data: T): string {
    const xml = this.serialize(data, this.options.rootElement || "root");
    if (this.options.xmlDeclaration) {
      return '<?xml version="1.0" encoding="UTF-8"?>\n' + xml;
    }
    return xml;
  }

  getContentType(): string {
    return "application/xml";
  }

  getSupportedTypes(): Array<string> {
    return ["application/xml", "text/xml"];
  }

  getPriority(): number {
    return 0.9;
  }

  /**
   * Serializes data to XML string.
   */
  private serialize(data: unknown, name: string): string {
    const rootElement = xmlName(name);
    if (data === null || data === undefined) {
      return `<${rootElement}></${rootElement}>`;
    }

    if (Array.isArray(data)) {
      const items = data.map((item) =>
        this.serialize(item, this.options.itemElement || "item"),
      );
      return `<${rootElement}>${this.formatXml(items.join(""))}</${rootElement}>`;
    }

    if (typeof data === "object") {
      const entries = Object.entries(data);
      const children: Array<string> = [];
      const attributes: Array<string> = [];

      for (const [key, value] of entries) {
        if (this.options.attributes?.includes(key)) {
          attributes.push(`${xmlName(key)}="${this.escapeXml(String(value))}"`);
        } else {
          children.push(this.serialize(value, key));
        }
      }

      const attrs = attributes.length > 0 ? " " + attributes.join(" ") : "";
      const content = children.join("");

      if (content) {
        return `<${rootElement}${attrs}>${this.formatXml(content)}</${rootElement}>`;
      }
      return `<${rootElement}${attrs}></${rootElement}>`;
    }

    // Primitive value
    return `<${rootElement}>${this.escapeXml(String(data))}</${rootElement}>`;
  }

  /**
   * Formats XML with indentation if pretty print is enabled.
   */
  private formatXml(xml: string): string {
    if (!this.options.prettyPrint) {
      return xml;
    }

    // Simple pretty printing (can be enhanced)
    let formatted = "";
    let indent = 0;
    const indentStr = "  ";

    for (let i = 0; i < xml.length; i++) {
      const char = xml[i];
      const nextChar = xml[i + 1];

      if (char === "<" && nextChar === "/") {
        indent--;
        formatted += "\n" + indentStr.repeat(Math.max(0, indent)) + char;
      } else if (char === "<") {
        if (i > 0 && xml[i - 1] !== ">") {
          formatted += "\n" + indentStr.repeat(indent);
        }
        formatted += char;
        if (nextChar !== "/" && nextChar !== "?") {
          indent++;
        }
      } else if (char === ">") {
        formatted += char;
        if (nextChar && nextChar !== "<") {
          formatted += "\n" + indentStr.repeat(indent);
        }
      } else {
        formatted += char;
      }
    }

    return formatted;
  }

  /**
   * Escapes XML special characters.
   */
  private escapeXml(str: string): string {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }
}
