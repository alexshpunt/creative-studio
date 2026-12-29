// Takes the look of the buttons, the menus and the colors of Circus for the viewers, which are pages of their own:
//   node tools/look.mjs <checkout of Circus>
// --check only tells whether parts/circus.css is still the look of this checkout.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const [checkout,isCheck] = process.argv.slice(2),src = join(checkout,'src'),target = join(import.meta.dirname,'../parts/circus.css');
const read = path => readFileSync(join(src,path),'utf8');
const files = JSON.parse(read('editor/vendor/modules.json')),cache = {};

/** A module of Circus by its name, as its own page loads it. */
function load(name) {
  if (!cache[name]) {
    const module = cache[name] = {exports:{}};
    new Function('module','exports','require',files[name].map(file => read(join('editor/vendor',file))).join(''))(module,module.exports,load);
  }
  return cache[name].exports;
}
/** The body of the rule with this selector. A selector that is gone must not pass unseen. */
function rule(css, selector) {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Circus has no rule ${selector}`);
  return css.slice(start + selector.length,css.indexOf('}',start) + 1);
}
/** All rules whose selector starts with this name. */
function family(css, name) {
  const found = css.match(new RegExp(`^\\${name}(?![\\w-])[^{}]*\\{[^}]*\\}`,'gm'));
  if (!found) throw new Error(`Circus has no rules ${name}`);
  return found.join('\n');
}
function errorColor(block) {
  const [color] = /--error:[^;]+;/.exec(block) ?? [];
  if (!color) throw new Error('Circus has no color --error');
  return `{ ${color} }`;
}

const [kit,page,panels,player] = ['kit.css','frame.html','panels/panels.css','document-review/player.css'].map(read);
const chevron = load('chevron'),sidebar = load('sidebar/styles');
const buttons = ['.minibtn','.minibtn:hover','.minibtn:is(:active,[aria-pressed=true])','.mainbtn','.mainbtn:hover','.mainbtn:active'];
// Any rule of a viewer wins over the layer, so its places and sizes stay.
const css = `/* Made by tools/look.mjs from the sources of Circus. */
@layer circus {
${[kit,chevron.css,...buttons.map(name => name + ' ' + rule(page,'\n' + name)),family(player,'.film-track'),family(player,'.film-marks'),
    `:root ${rule(panels,'#main')}`,`:root ${errorColor(rule(sidebar,':host'))}`].join('\n')}
}
`;
if (!isCheck) writeFileSync(target,css);
else if (readFileSync(target,'utf8') !== css) throw new Error('Circus looks different now. Run node tools/look.mjs <checkout of Circus>.');
