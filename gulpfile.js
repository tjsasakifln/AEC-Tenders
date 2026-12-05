const path = require('path');
const { task, src, dest, parallel } = require('gulp');

// Copy static assets (icons and codex .node.json) that tsc does not emit.
function copyNodeAssets() {
	return src(path.resolve('nodes', '**', '*.{png,svg,node.json}')).pipe(
		dest(path.resolve('dist', 'nodes')),
	);
}

task('build:icons', parallel(copyNodeAssets));
