const cues={
 message:[[784,0,.15],[988,.08,.19]],sent:[[660,0,.13],[880,.065,.13]],
 task:[[392,0,.19],[523.25,.12,.19],[659.25,.25,.23]],updated:[[523,.01,.16],[587,.10,.18]],
 notification:[[587.33,0,.17],[783.99,.09,.22]],success:[[523,0,.14],[659,.07,.17]],
 error:[[349,0,.22],[262,.12,.23]],warning:[[440,0,.12],[440,.18,.17]],reminder:[[659,0,.21],[523,.15,.18],[659,.30,.23]]
};

export function renderCue(ctx,kind,level){
 const volume=Math.max(0,Math.min(1,level));
 if(!volume||!Object.hasOwn(cues,kind))return;
 const start=ctx.currentTime+.008;
 for(const [frequency,offset,duration] of cues[kind]){
   const t=start+offset,main=ctx.createOscillator(),harmonic=ctx.createOscillator();
   const envelope=ctx.createGain(),mix=ctx.createGain();
   main.frequency.value=frequency;
   harmonic.frequency.value=frequency*2;
   mix.gain.value=.12;
   envelope.gain.setValueAtTime(.0001,t);
   envelope.gain.linearRampToValueAtTime(.13*volume,t+.013);
   envelope.gain.exponentialRampToValueAtTime(.0001,t+duration);
   main.connect(envelope);harmonic.connect(mix);mix.connect(envelope);envelope.connect(ctx.destination);
   main.start(t);harmonic.start(t);main.stop(t+duration+.01);harmonic.stop(t+duration+.01);
   main.onended=()=>{main.disconnect();harmonic.disconnect();mix.disconnect();envelope.disconnect();};
 }
}
