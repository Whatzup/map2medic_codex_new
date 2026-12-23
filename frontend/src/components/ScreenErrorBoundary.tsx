import React from 'react';

export class ScreenErrorBoundary extends React.Component<{
  children:React.ReactNode;onHome?:()=>void;
},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(){
    // No exception message or component props, which may contain medical data.
    console.error(JSON.stringify({event:'screen_render_failed'}));
  }
  render(){
    if(!this.state.failed)return this.props.children;
    return <section className="m-4 rounded-xl border bg-white p-6 space-y-3" role="alert">
      <h2 className="text-lg font-bold">This screen could not be displayed</h2>
      <p>Your saved records are still available. Check your orders before repeating a payment or booking.</p>
      <div className="flex gap-4">
        <button className="rounded-lg bg-teal-800 p-3 text-white" onClick={()=>this.setState({failed:false})}>Try opening again</button>
        {this.props.onHome&&<button onClick={this.props.onHome}>Go to home</button>}
      </div>
    </section>;
  }
}
