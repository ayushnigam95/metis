// Sparse phrase classifier. Each feature contributes at most once per post.
// A strong phrase or two independent supporting terms reach the threshold.
// Manifest loading and reconnect injection can overlap in the same isolated world.
globalThis.MetisLite ??= (() => {
  const features = {
    Hawabaaji: [
      "agree or disagree|comment interested|comment yes|type yes|comment below to get|like and repost|like and share to get|repost to get|do you agree comment|only 1 percent of people|most people will never understand|guaranteed overnight success|secret to becoming rich|get rich quick|comment guide|comment link|comment below and i ll|drop a yes|comment send|comment pdf",
      "hustle|grind|millionaire|overnight success|zero to hero|self made|everyone doubted me|nobody believed in me|prove them wrong|proved them wrong|against all odds|my secret|changed my life|10x|100x|passive income|financial freedom|in just|dm me|comment below|agree|follow me|read that again|let that sink in|unpopular opinion|hard truth|success mindset|crorepati|lakh|crore|mindset shift",
    ],
    Marketing: [
      "sponsored advertisement|marketing|seo|lead generation|brand awareness|brand building|growth hacking|ad campaign|content strategy|paid ads|demand generation|customer acquisition|search engine optimization",
      "brand|campaign|audience|conversion|traffic|advertising|engagement|branding|funnel|ads",
    ],
    HR: [
      "hr|human resources|talent acquisition|employee retention|employee engagement|workplace culture|recruitment|hrbp|people operations|employee benefits|employee relations|performance reviews",
      "employees|workplace|policies|hiring|recruiters|onboarding|payroll|culture|retention|recruiting",
    ],
    "Job openings": [
      "we are hiring|we re hiring|i am hiring|i m hiring|now hiring|hiring for|job opening|job vacancy|job vacancies|open positions|apply now|send your resume|share your cv|join our team|hiring alert|hiring drive|walk in interview",
      "hiring|vacancy|applicants|resume|apply|openings|internship|immediate joiners|job description|send your cv",
    ],
    Sales: [
      "sales|cold outreach|cold calling|book a demo|schedule a demo|limited time offer|buy now|free trial|cold email|close deals|request a quote",
      "pipeline|prospects|outreach|customers|revenue|selling|demo|quota|discount|pricing",
    ],
    "Career updates": [
      "starting a new position|started a new position|new role as|joined as|work anniversary|promoted to|new chapter in my career|my last day|excited to join|thrilled to join|happy to share that i have joined",
      "thrilled|excited|delighted|joined|promotion|new role|new position|milestone",
    ],
    Events: [
      "register now|register today|save the date|reserve your spot|save your seat|join us for|sign up for our|grab your ticket|registration is open",
      "webinar|conference|workshop|meetup|summit|event|register|attend|invitation|rsvp|join us|tickets|live",
    ],
  };

  function normalize(text) {
    return text.normalize("NFKC")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
      .toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || [];
  }

  function key(word) {
    if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
    return word.length > 4 && /[^sui]s$/.test(word) ? word.slice(0, -1) : word;
  }
  const skip = new Set("a an the of to about for in on and or posts".split(" "));

  function compile(topics) {
    const index = new Map();
    const custom = [];
    const widths = new Map();
    for (const topic of topics) {
      if (!Object.hasOwn(features, topic)) {
        for (const alias of topic.split(",")) {
          const words = normalize(alias).filter(w => !skip.has(w)).map(key);
          if (words.length) custom.push({ topic, words });
        }
        continue;
      }
      features[topic].forEach((list, group) => {
        for (const phrase of list.split("|")) {
          const tokens = normalize(phrase).map(key);
          widths.set(tokens[0], Math.max(widths.get(tokens[0]) || 0, tokens.length));
          const name = tokens.join(" ");
          if (!index.has(name)) index.set(name, []);
          index.get(name).push({ topic, weight: group ? 1 : 2 });
        }
      });
    }

    return text => {
      const tokens = normalize(text).map(key);
      const words = new Set(tokens);
      for (const alias of custom) {
        if (alias.words.every(word => words.has(word))) return alias.topic;
      }
      const scores = new Map();
      const seen = new Set();
      for (let i = 0; i < tokens.length; i++) {
        const width = widths.get(tokens[i]);
        if (!width) continue;
        let phrase = "";
        for (let j = i; j < Math.min(i + width, tokens.length); j++) {
          phrase += (j === i ? "" : " ") + tokens[j];
          const hits = index.get(phrase);
          if (!hits || seen.has(phrase)) continue;
          seen.add(phrase);
          for (const { topic, weight } of hits) {
            scores.set(topic, (scores.get(topic) || 0) + weight);
          }
        }
      }
      let best = null, high = 1;
      for (const [topic, score] of scores) {
        if (score > high) { best = topic; high = score; }
      }
      return best;
    };
  }
  return { compile };
})();
