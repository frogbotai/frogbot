import ts from 'typescript';

const slideClass = /\bfb-slide-(?:(?:up|right|left|down)-[123]|none)(?![\w-])/;
const stateRole = /^(?:tab|switch|checkbox|radio)$/;
const radixButton =
  /^(?:\w+\.)?(?:DropdownMenuTrigger|PopoverTrigger|DialogTrigger|SheetTrigger|DialogClose|SheetClose|Close)$/;

/**
 * Lines of the raw `<button>` elements, and of the Radix triggers and close buttons that render
 * their own `<button>` (no `asChild`), in a TSX source that name no `fb-slide-*` class and carry
 * no state: a literal tab, switch, checkbox or radio role, `aria-pressed` or `aria-selected`.
 * `aria-checked` counts only with such a role, since without one the button renders as a plain
 * action.
 */
export function unslidButtons(file, source) {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  const found = [];

  const visit = (node) => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      rendersButton(node, sourceFile) &&
      !slid(node.attributes, sourceFile)
    ) {
      found.push(sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1);
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);

  return found;
}

function rendersButton(node, sourceFile) {
  const tag = node.tagName.getText(sourceFile);

  return (
    tag === 'button' ||
    (radixButton.test(tag) &&
      !node.attributes.properties.some(
        (attribute) =>
          ts.isJsxAttribute(attribute) && attribute.name.getText(sourceFile) === 'asChild',
      ))
  );
}

function slid(attributes, sourceFile) {
  const named = new Map();

  for (const attribute of attributes.properties) {
    if (ts.isJsxAttribute(attribute)) named.set(attribute.name.getText(sourceFile), attribute);
  }

  const className = named.get('className');

  if (
    className?.initializer &&
    strings(className.initializer).some((text) => slideClass.test(text))
  ) {
    return true;
  }

  const role = named.get('role')?.initializer;
  const roleText = role && literal(role);

  return (
    (roleText !== undefined && stateRole.test(roleText)) ||
    named.has('aria-pressed') ||
    named.has('aria-selected')
  );
}

function literal(initializer) {
  if (ts.isStringLiteral(initializer)) return initializer.text;

  const expression = ts.isJsxExpression(initializer) ? initializer.expression : undefined;

  return expression && ts.isStringLiteralLike(expression) ? expression.text : undefined;
}

function strings(node) {
  const texts = [];

  const visit = (child) => {
    if (ts.isStringLiteralLike(child)) texts.push(child.text);
    else if (ts.isTemplateExpression(child)) {
      texts.push(child.head.text, ...child.templateSpans.map((span) => span.literal.text));
    }

    ts.forEachChild(child, visit);
  };

  visit(node);

  return texts;
}
