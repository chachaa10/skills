const rule = {
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.type !== 'Line' && comment.type !== 'Block') {
            continue;
          }
          context.report({ loc: comment.loc, message: 'Comments are not allowed in source code.' });
        }
      },
    };
  },
};

const plugin = { meta: { name: 'zero-comments' }, rules: { 'no-comments': rule } };

export default plugin;
