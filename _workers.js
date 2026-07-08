const MAIN_DOMAIN = "gemini.google.com";
const INJECT_PROXY_SCRIPT = `
<script>
(function(){
    ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection'].forEach(function(obj) {
        if (window[obj]) {
            window[obj] = function() { console.warn('WebRTC is disabled to prevent IP leak.'); };
            window[obj].prototype = {};
        }
    });

    const workerOrigin = location.origin;
    const pPath = '/__proxy/';
    
    function getProxyUrl(url) {
        if (typeof url !== 'string') return url;
        let targetUrl = url;
        if (url.startsWith('//')) targetUrl = window.location.protocol + url;
        if (!targetUrl.startsWith('http')) return url;
        if (targetUrl.startsWith(workerOrigin)) return url;
        
        try {
            const u = new URL(targetUrl);
            const domains = ['google.com', 'gstatic.com', 'googleapis.com', 'googleusercontent.com', 'googleadservices.com', 'googletagmanager.com', 'google-analytics.com'];
            if (domains.some(d => u.hostname.includes(d))) {
                if (u.hostname === 'gemini.google.com') {
                    return workerOrigin + u.pathname + u.search + u.hash;
                }
                return workerOrigin + pPath + u.hostname + u.pathname + u.search + u.hash;
            }
        } catch(e) {}
        return url;
    }

    const oFetch = window.fetch;
    window.fetch = function(req, init) {
        if (typeof req === 'string') {
            req = getProxyUrl(req);
        } else if (req instanceof Request) {
            const newUrl = getProxyUrl(req.url);
            if (newUrl !== req.url) req = new Request(newUrl, req);
        }
        return oFetch.call(this, req, init);
    };

    const oOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(method, url) {
        return oOpen.call(this, method, getProxyUrl(url), ...Array.prototype.slice.call(arguments, 2));
    };

    if (navigator.sendBeacon) {
        const oBeacon = navigator.sendBeacon;
        navigator.sendBeacon = function(url, data) {
            return oBeacon.call(this, getProxyUrl(url), data);
        };
    }
    const origScriptSrc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
    if (origScriptSrc) {
        Object.defineProperty(HTMLScriptElement.prototype, 'src', {
            get: function() { return origScriptSrc.get.call(this); },
            set: function(val) { origScriptSrc.set.call(this, getProxyUrl(val)); }
        });
    }
})();
</script>
`;

function parseUpstreamInfo(url, request) {
    let upstreamHost = MAIN_DOMAIN;
    let upstreamPath = url.pathname;

    if (url.pathname.startsWith('/__proxy/')) {
        const remaining = url.pathname.substring(9);
        const slashIdx = remaining.indexOf('/');
        if (slashIdx === -1) {
            upstreamHost = remaining;
            upstreamPath = '/';
        } else {
            upstreamHost = remaining.substring(0, slashIdx);
            upstreamPath = remaining.substring(slashIdx);
        }
    } else {
        if (upstreamPath.startsWith('/sorry/') || upstreamPath.startsWith('/recaptcha/')) {
            upstreamHost = "www.google.com";
        } else if (['/ServiceLogin', '/CheckCookie', '/v3/signin', '/signin', '/Logout', '/accountchooser', '/ManageAccount'].some(p => upstreamPath.startsWith(p))) {
            upstreamHost = "accounts.google.com";
        } else if (upstreamPath.startsWith('/_/')) {
            const referer = request.headers.get('referer') || '';
            if (referer.includes('ServiceLogin') || referer.includes('signin') || referer.includes('accounts')) {
                upstreamHost = "accounts.google.com";
            }
        }
    }
    return { upstreamHost, upstreamPath };
}

function createNewRequest(request, url, upstreamHost, upstreamPath, originHostname) {
    const newRequestHeaders = new Headers();
    
    for (const [key, value] of request.headers) {
        const lowerKey = key.toLowerCase();
        const blockedHeaders = [
            'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 
            'x-forwarded-for', 'x-real-ip', 'cdn-loop', 'x-client-ip', 
            'true-client-ip', 'forwarded', 'x-forwarded-host', 'x-forwarded-proto'
        ];
        
        if (blockedHeaders.includes(lowerKey)) {
            continue;
        }

        if (lowerKey === 'origin' || lowerKey === 'referer') {
            newRequestHeaders.set(key, value.replace(new RegExp(originHostname, "g"), MAIN_DOMAIN));
        } else if (value.includes(originHostname)) {
            newRequestHeaders.set(key, value.replace(new RegExp(originHostname, "g"), upstreamHost));
        } else {
            newRequestHeaders.set(key, value);
        }
    }
    
    newRequestHeaders.set("Host", upstreamHost);
    newRequestHeaders.set("Accept-Encoding", "identity");
    newRequestHeaders.set("X-Real-IP", "127.0.0.1");
    newRequestHeaders.set("X-Forwarded-For", "127.0.0.1");
    newRequestHeaders.set("CF-Connecting-IP", "127.0.0.1");

    const targetUrl = new URL(url.href);
    targetUrl.hostname = upstreamHost;
    targetUrl.pathname = upstreamPath;
    targetUrl.search = targetUrl.search.replace(new RegExp(originHostname, "g"), MAIN_DOMAIN);

    const hasBody = ["POST", "PUT", "PATCH"].includes(request.method);
    
    const requestOptions = {
        method: request.method,
        headers: newRequestHeaders,
        body: hasBody ? request.body : null,
        redirect: 'manual',
        duplex: hasBody ? 'half' : undefined
    };

    return new Request(targetUrl.toString(), requestOptions);
}

function replaceGoogleUrlsWithProxy(text, originHostname) {
    if (!text) return text;
    const regex = /https?:\/\/([a-zA-Z0-9.-]+(?:googleusercontent\.com|gstatic\.com|googleapis\.com|google\.com|google\.cn|googleadservices\.com|googletagmanager\.com|google-analytics\.com))/gi;
    return text.replace(regex, (match, domain) => {
        if (domain === originHostname) return match;
        if (domain === 'gemini.google.com') return `https://${originHostname}`;
        return `https://${originHostname}/__proxy/${domain}`;
    });
}

function setResponseHeaders(originalResponse, originHostname, request) {
    const newResponseHeaders = new Headers(originalResponse.headers);
    
    const contentType = newResponseHeaders.get("content-type") || "";
    if (contentType.includes("text/html")) {
        newResponseHeaders.delete("content-encoding");
        newResponseHeaders.delete("content-length");
    }
    const headersToRemove = [
        'content-security-policy', 'content-security-policy-report-only',
        'require-trusted-types-for', 'document-policy', 
        'x-frame-options', 'cross-origin-opener-policy',
        'cross-origin-embedder-policy', 'cross-origin-resource-policy', 'clear-site-data',
        'report-to', 'nel'
    ];
    headersToRemove.forEach(name => newResponseHeaders.delete(name));

    const reqOrigin = request.headers.get("origin");
    if (reqOrigin) {
        newResponseHeaders.set("Access-Control-Allow-Origin", reqOrigin);
        newResponseHeaders.set("Access-Control-Allow-Credentials", "true");
    } else {
        newResponseHeaders.set("Access-Control-Allow-Origin", "*");
    }
    newResponseHeaders.set("Access-Control-Allow-Headers", "*");
    newResponseHeaders.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");

    if (originalResponse.headers.has('set-cookie')) {
        newResponseHeaders.delete('set-cookie'); 
        const cookies = originalResponse.headers.getSetCookie();
        for (let cookie of cookies) {
            cookie = cookie.replace(/Domain=[^;]+;?/gi, '');
            cookie = cookie.replace(/SameSite=[^;]+;?/gi, '');
            newResponseHeaders.append('set-cookie', cookie);
        }
    }
    for (const [key, value] of originalResponse.headers) {
        const lowerKey = key.toLowerCase();
        if (lowerKey === 'location' || lowerKey === 'x-goog-upload-url' || lowerKey === 'x-goog-upload-command') {
            if (value.includes('google')) {
                newResponseHeaders.set(key, replaceGoogleUrlsWithProxy(value, originHostname));
            }
        }
    }

    return newResponseHeaders;
}

export default {
    async fetch(request, env, ctx) {
        try {
            if (request.method === "OPTIONS") {
                return new Response(null, {
                    headers: {
                        "Access-Control-Allow-Origin": request.headers.get("origin") || "*",
                        "Access-Control-Allow-Credentials": "true",
                        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
                        "Access-Control-Allow-Headers": "*"
                    }
                });
            }

            const url = new URL(request.url);
            const originHostname = url.hostname;
            const { upstreamHost, upstreamPath } = parseUpstreamInfo(url, request);

            const newRequest = createNewRequest(request, url, upstreamHost, upstreamPath, originHostname);
            const originalResponse = await fetch(newRequest);
            const newResponseHeaders = setResponseHeaders(originalResponse, originHostname, request);

            const contentType = newResponseHeaders.get("content-type") || "";
            const isModifiableText = contentType.includes("text/html");
            const isApiOrStream = request.method !== 'GET' || url.pathname.includes('batchexecute') || url.pathname.includes('/upload/');

            let body;
            if (isModifiableText && !isApiOrStream) {
                let text = await originalResponse.text();
                
                text = text.replace(/content-security-policy/gi, 'content-security-dummy');
                text = text.replace(/integrity\s*=\s*["'][^"']*["']/gi, '');
                
                text = replaceGoogleUrlsWithProxy(text, originHostname);
                
                text = text.replace(/<head>/i, '<head>' + INJECT_PROXY_SCRIPT);
                
                body = text;
            } else {
                body = originalResponse.body;
            }

            return new Response(body, {
                status: originalResponse.status,
                statusText: originalResponse.statusText,
                headers: newResponseHeaders,
            });

        } catch (error) {
            return new Response(`Worker Proxy Error: ${error.message}`, { 
                status: 500,
                headers: { "Content-Type": "text/plain" }
            });
        }
    },
};
