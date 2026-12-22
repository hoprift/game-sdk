// Party polling schedule. The server marks players offline after 90 seconds without a request.
export function pollDelay({open,embedded,party,hidden,failures,live=false},random=Math.random()){
    // Spread retries, so an API restart is not followed by a synchronized burst.
    if(failures>0)return Math.round(Math.min(30000,2500*2**Math.min(failures,4))*(.75+random/4))
    // The stream delivers the party. Only the friend list of an open panel still needs requests.
    if(live)return open&&!hidden?10000:120000
    if(hidden)return party?5000:30000
    if(open||party)return 2500
    return embedded?8000:15000
}
