/* eslint-env browser */
// Where tunings meet, the roll names the step of each beside the plot: 0\31 · 0\12. Beside a narrow gutter that runs
// past the edge. There the first one stays whole, and the others are counted: 0\31+1.
export const shorter=text=>{const [first,...others]=text.split(' · ');return others.length?[first+(others.length===1&&/^\+\d+$/.test(others[0])?others[0]:'+'+others.length),first]:[];};

export function installAxisLabels(roll){
 roll.addOverlay(()=>{
  const labels=[...roll.element.querySelectorAll('.degree-label')].filter(l=>l.textContent.includes(' · '));
  if(!labels.length)return;
  const edge=roll.element.getBoundingClientRect().left+1;
  for(const label of labels)for(const text of shorter(label.textContent)){
   if(label.getBoundingClientRect().left>=edge)break;
   label.textContent=text;
  }
 },{place:'top',clip:false});
}
