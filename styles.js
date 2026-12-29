export default `
.studio-view {position:absolute;inset:0;display:flex;flex-direction:column;background:var(--bg)}
.tab-panes>.studio-view {inset:auto}
.studio-stage {position:relative;flex:1;min-height:0;overflow:hidden}
.studio-stage>iframe {display:block;width:100%;height:100%;border:0}
.studio-stage .picture-pin.behind:not(.review-current,:hover) {opacity:.35}
.studio-file {position:relative;height:100%}
.studio-tab {position:relative}
.review-page:has(>.studio-file) {height:100%;padding:0;overflow:hidden;scrollbar-gutter:auto}
/* The tabs stand in the header of the page, left of its buttons. */
.studio-page>.page-head {position:absolute;inset:0 0 auto;z-index:4;border:0;background:none;pointer-events:none}
.studio-page>.page-head>* {pointer-events:auto}
.studio-page>.page-head>:is(.studio-send,.studio-work) {margin-left:auto}
.studio-page>.page-head>.studio-send:not([hidden])+.studio-work {margin-left:0}
.studio-page>.page-head>.studio-work svg {display:none;width:16px;height:16px}
#main>.studio-page .studio-work:not([hidden])~#actToggle {margin-left:0}
@container (width < 480px) {
  .studio-page>.page-head>.studio-work svg {display:block}
  .studio-page>.page-head>.studio-work span {display:none}
}
.studio-page>.card-empty,.studio-stage>.card-empty {position:absolute;inset:0;display:grid;place-items:center}
`;
