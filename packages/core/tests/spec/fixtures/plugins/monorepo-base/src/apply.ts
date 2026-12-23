import { definePlugin } from '@genara-io/plugin-sdk';

const GITIGNORE = `# dependencies
node_modules/

# build output
dist/
out/

# coverage
coverage/
*.lcov

# environment files carry real values; example.env is the template
.env
.env.*
!example.env

# editor
.idea/
.DS_Store
`;

const EDITORCONFIG = `root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
indent_style = space
indent_size = 2
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false
`;

export default definePlugin({
  async apply(ctx) {
    await ctx.workspace.write('.gitignore', GITIGNORE);
    await ctx.workspace.write('.editorconfig', EDITORCONFIG);
  },
});
