import * as vscode from 'vscode';

// Global set to track which long class attributes are currently hidden
// Key format: uri.toString()-matchIndex-classesLength
const hiddenRanges = new Set<string>();

// Decoration type that completely hides the long class string
// and visually replaces it with "_" inside the quotes: class="_"
const hideDecoration = vscode.window.createTextEditorDecorationType({
    // Make the original text invisible and collapse its width
    opacity: '0',
    letterSpacing: '-1000px',   // Extreme collapse

    // Insert '"' + '_' right before the hidden range (opens quote + placeholder)
    before: {
        contentText: '_',
        margin: '0',
    },
    // Insert closing quote right after the hidden range
    after: {
        contentText: '',
        margin: '0',
    },
});

// CodeLens provider – adds the ▼/▶ clickable arrows next to long class attributes
class ClassCodeLensProvider implements vscode.CodeLensProvider {
    // Main method: find all long class/className attributes and create lenses
    public provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
        const lenses: vscode.CodeLens[] = [];
        const text = document.getText();
        const regex = /class(Name)?="([^"]+)"/g;  // Matches class="..." or className="..."

        let match;
        while ((match = regex.exec(text))) {
            const classes = match[2];
            if (classes.length < 30) continue;  // Ignore short class lists

            // Place the CodeLens at the start of the attribute
            const startPos = document.positionAt(match.index);
            const range = new vscode.Range(startPos, startPos);

            // Unique key for this specific attribute instance
            const key = this.makeKey(document.uri, match.index, classes.length);
            const isHidden = hiddenRanges.has(key);

            // Create the clickable lens with appropriate title
            lenses.push(
                new vscode.CodeLens(range, {
                    title: isHidden ? '▶ Show classes' : '▼ Hide classes',
                    command: 'classHider.toggleAt',
                    arguments: [document.uri, match.index, classes.length],
                })
            );
        }

        return lenses;
    }

    // Helper to create consistent keys
    private makeKey(uri: vscode.Uri, index: number, len: number): string {
        return `${uri.toString()}-${index}-${len}`;
    }
}

// Hover provider – shows the full hidden class list when hovering over the "_"
class ClassHoverProvider implements vscode.HoverProvider {
    public provideHover(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.Hover | undefined {
        const text = document.getText();
        const offset = document.offsetAt(position);
        const regex = /class(Name)?="([^"]+)"/g;

        let match;
        while ((match = regex.exec(text))) {
            const classes = match[2];
            if (classes.length < 30) continue;

            // Calculate exact range of the class content (inside the quotes)
            const attrName = match[1] ? 'className' : 'class';
            const classesStartOffset = match.index + attrName.length + 2; // +2 for ="
            const classesEndOffset = classesStartOffset + classes.length;

            // Check if cursor is over the (now hidden) class area
            if (offset < classesStartOffset || offset > classesEndOffset) continue;

            // Check if this instance is currently hidden
            const key = `${document.uri.toString()}-${match.index}-${classes.length}`;
            if (!hiddenRanges.has(key)) continue;

            // Return hover with full class list in a code block
            return new vscode.Hover(
                new vscode.MarkdownString('```txt\n' + classes + '\n```')
            );
        }

        return undefined;
    }
}

// Main activation function – called when the extension is activated
export function activate(context: vscode.ExtensionContext) {
    const codeLensProvider = new ClassCodeLensProvider();

    // Register CodeLens for HTML, JSX, and TSX files
    context.subscriptions.push(
        vscode.languages.registerCodeLensProvider(
            ['html', 'javascriptreact', 'typescriptreact'],
            codeLensProvider
        )
    );

    // Register hover provider for the same languages
    context.subscriptions.push(
        vscode.languages.registerHoverProvider(
            ['html', 'javascriptreact', 'typescriptreact'],
            new ClassHoverProvider()
        )
    );

    // Register the command that toggles hiding/showing a specific class attribute
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'classHider.toggleAt',
            (uri: vscode.Uri, index: number, length: number) => {
                const key = `${uri.toString()}-${index}-${length}`;

                // Toggle the hidden state
                if (hiddenRanges.has(key)) {
                    hiddenRanges.delete(key);
                } else {
                    hiddenRanges.add(key);
                }

                // Re-apply decorations immediately
                applyDecorations();
            }
        )
    );

    // Re-apply decorations when switching editors
    context.subscriptions.push(
        vscode.window.onDidChangeActiveTextEditor(applyDecorations)
    );

    // Re-apply when any document changes (in case classes are edited)
    context.subscriptions.push(
        vscode.workspace.onDidChangeTextDocument(applyDecorations)
    );

    // Apply decorations immediately on activation (for already open files)
    applyDecorations();
}

// Function to apply (or remove) hiding decorations in the active editor
function applyDecorations() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;

    const text = editor.document.getText();
    const regex = /class(Name)?="([^"]+)"/g;
    const decorations: vscode.DecorationOptions[] = [];

    let match;
    while ((match = regex.exec(text))) {
        const classes = match[2];
        if (classes.length < 30) continue;

        const key = `${editor.document.uri.toString()}-${match.index}-${classes.length}`;
        if (!hiddenRanges.has(key)) continue;  // Only hide if toggled

        // Calculate precise range: only the content inside the quotes
        const attrName = match[1] ? 'className' : 'class';
        const classesStartOffset = match.index + attrName.length + 2; // after ="

        const start = editor.document.positionAt(classesStartOffset);
        const end = editor.document.positionAt(classesStartOffset + classes.length);

        // Add decoration for this range
        decorations.push({
            range: new vscode.Range(start, end),
        });
    }

    // Apply all decorations at once
    editor.setDecorations(hideDecoration, decorations);
}