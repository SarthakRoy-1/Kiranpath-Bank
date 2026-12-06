// Yes/no is decided here by keyword, never by a language model.
import { normalize } from './text.ts'

// A yes needs a yes word or a yes phrase, and every other word must be harmless. One unknown word means it is not a yes.
// Each list covers English and Hindi, including how one language's recogniser writes another's words.
const words = (...lists: string[]) => new Set(normalize(lists.join(' ')).split(' '))
const phrases = (...list: string[]) => new Set(list.map(normalize))
// "ok", "sure" and the like count as yes (the owner's decision). "hmm", "अच्छा" and a bare "जी" do not.
const YES = words(
  'yes yess yesss yeah yea yeh yah yaa yaah ya yep yup yups aye affirmative ok okay okk okey okie k sure surely certainly definitely absolutely',
  'correct right fine alright perfect agreed confirm confirmed proceed continue done approved',
  'haan haa han haanji hanji theek thik sahi bilkul zaroor jarur chalega',
  'हाँ हा हान हाँजी यस येस यैस हओ ओके ओक श्योर ठीक सही बिल्कुल बिलकुल ज़रूर अवश्य करेक्ट डन कन्फर्म कन्फर्म्ड चलेगा',
)
const POLITE = words('please plz pls sir madam ji thanks thank you kindly now then so', 'जी सर मैडम भैया दीदी प्लीज़ प्लीज धन्यवाद अब तो')
const FILLER = words(
  'do it that this go ahead put fill add of course',
  'is its all everything you can may the on button looks good great press carry yeah',
  'kar karo kijiye dijiye de bhar hai aage',
  'कर करो करें कीजिए कीजिये दो दें दीजिए दीजिये भर लिख लिखो लिखिए है अच्छा',
  'सब कुछ हैं चलिए चलो आगे बढ़िए बढ़ें बढ़ो दबा दबाइए दीजिएगा करिए करिये बटन बात',
  )
// "Go ahead", clear enough without a yes word. Polite words around them are ignored.
const PHRASES = phrases(
  // Whole replies only: any other word beside them makes the reply unclear.
  'that s right', 'that is right', 'that s correct', 'that is correct', 'that s fine', 'that is fine', 'everything looks good', 'all the details are correct', 'all details are correct',
  'yes that s what i said', 'that s what i said', 'yes that s what i wanted', 'yes much better', 'yes now it s correct', 'go ahead and press it', 'i m ready', 'i am ready', 'okay i m ready', 'ok i m ready',
  'सारी जानकारी सही है', 'सब जानकारी सही है', 'हाँ मैंने यही बताया था', 'हाँ मुझे यही चाहिए था', 'अब सही हो गया', 'अब ठीक है', 'अच्छा है आगे बढ़ो', 'आगे बढ़ सकते हो', 'आगे बढ़ सकते हैं', 'मैं तैयार हूँ', 'ठीक है मैं तैयार हूँ',
  'do it', 'do that', 'please do', 'go ahead', 'go on', 'carry on', 'go for it', 'press it', 'of course', 'why yes', 'you may', 'you can', 'all good', 'looks good', 'sounds good',
  'kar do', 'kar dijiye', 'kar de', 'karo', 'chalo', 'chaliye', 'aage badho', 'aage badhiye',
  'कर दो', 'कर दें', 'कर दे', 'कर दीजिए', 'कर दीजिये', 'भर दो', 'भर दीजिए', 'लिख दो', 'लिख दीजिए', 'करो', 'करें', 'करिए', 'कीजिए',
  'चलो', 'चलिए', 'आगे बढ़ो', 'आगे बढ़िए', 'आगे बढ़ें', 'आगे बढ़ाइए', 'दबा दो', 'दबा दीजिए', 'दबाइए', 'हो जाए',
)
// A question is not an answer, and "correct it" or "ठीक करो" asks for a change.
const NOT_CONSENT = /^(is|are|can|should|shall|will|would|may i|क्या) |^correct (it|this|that|the)\b|(ठीक|सही|theek|thik|sahi) (कर|की|kar|kij)/u
// Any one of these anywhere makes the reply a no, whatever else was said.
const NO = words(
  'no noo nooo nope nopes nah nay not never none neither dont don cant stop cancel cancelled wait wrong reject rejected deny denied negative incorrect mistake error false isn',
  'later disagree refuse decline hold pause skip',
  'nahi nahin nahee nai naa na mat ruko rukiye rukho galat baad thahro nako',
  'नहीं नही नहि ना न नो मत रुको रुकिए रुकिये रुकें रोको रोकिए रहने छोड़ो छोड़िए बंद गलत कैंसल गलती मना बाद इनकार इंकार अस्वीकार रद्द निरस्त ठहरो ठहरिए ठहरें थमो',
)

export type Reply = 'yes' | 'no' | 'unclear'

/** Callers must treat 'unclear' (including silence) exactly like 'no'. */
export function parseReply(text: string): Reply {
  const said = normalize(text)
  const all = said.split(' ')
  if (all.some((word) => NO.has(word))) return 'no'
  if (/[?？]\s*$/.test(text) || NOT_CONSENT.test(said)) return 'unclear'
  const clear = all.some((word) => YES.has(word)) && all.every((word) => YES.has(word) || FILLER.has(word) || POLITE.has(word))
  const bare = all.filter((word) => !POLITE.has(word)).join(' ')
  return clear || PHRASES.has(said) || PHRASES.has(bare) ? 'yes' : 'unclear'
}
