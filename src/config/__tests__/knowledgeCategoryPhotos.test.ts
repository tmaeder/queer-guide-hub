import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '../knowledgeCategoryPhotos';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '../knowledgeEditorial';
import { ARTICLE_PHOTOS, OBSERVANCE_PHOTOS } from '../knowledgeArticlePhotos';
import { KNOWLEDGE_TOPIC_MEDIA } from '../knowledgeTopicMedia';
import { HELD_KNOWLEDGE_COVERS } from '../../../scripts/vite/knowledge-cover-release-hold';

const pendingRights = [
  'ableism',
  'accountability',
  'bodyguard',
  'clothing',
  'coven',
  'gender-neutral',
  'gender-studies',
  'menopause',
  'mental-illness',
  'motivation',
  'rainbow-washing',
  'stigma',
  'violence-prevention',
  'intersex',
  'intersex-awareness-day',
  'bipoc',
  'chemsex',
  'doxxing',
  'gender',
  'gender-euphoria',
  'gender-fluid',
  'gender-identity',
  'humor',
  'inclusion',
  'leadership',
  'non-binary',
  'safe-space',
  'safe-word',
  'safety-planning',
  'sapphic',
  'sexual-orientation',
  'violence',
] as const;

// Original exact rendition pins, including held candidates (not publication approval).
const candidateDigests = {
  'gender-role': '47ff5cf2b35c8ae7ca23a61b7b02d3081384ba358eda29ec5a0f6a9bc71f079b',
  'identity-politics': 'd9871d13a29ae72e62f22c22decd0e6a60a9a7f69d8f5313f9923974085c37c1',
  'community-accountability': 'f2cc5898256c002c0767c77d5c41f51506d5d4a1fba5bcc6066f77ad7c9d48b2',
  'online-abuse-reporting': '8db9d592fa1050d86c032c4d5f32994017a80361e3a501071e3d25b062b54180',
  'gay-icon': '52a107299c9a26e8b39272ecffe7e2b57cc5b6f06e32fad3e19dc079cc16922c',
  femme: '3e247ec6cec25d6271a6f9027abcb67701e2fbb64364e5b2a744e7cec4b34824',
  masculinity: '63433e43850253dcdc98ae7b708e2ec814f6161c15a3afc7f6df4c921c95e0f5',
  butterfly: '31733c07d5df29d11f581d79609f7a4d36a5a00f91d817b3792b92483eb7a687',
  enchantress: '3a8f8451e1fad3c480731efa32d4352d537ebb9d03162a570ea69a4f71d7dbe2',
  'first-homosexual-movement': 'eea635a6e94588af9ba7a28ab56dd9596b4ce8ec77fbb3e601411c6d547d15e2',
  'mental-health-assessment': '5f955bfcda85939f0c4da9664d769643738b931a9027d3d268eb7e4e01f7aa9b',
  sexparty: '0e9573b8ebec5ea68dc8673885269a957522e8d3b6885d54acf09e7b53782cab',
  'circus-master': 'df957b25c7d38824a4a8a971633367c46d05999ea36ab3e2d9a9e651100d6092',
  captain: 'b42e9b36491b7398f9399ed4478b0520102eeadc1b5cf2bfea672bb52c6f6d1d',
  'warrior-princess': '5f0d3f6ba2f699e4edc542eadb197b0d641acf03d8457bb993623f06f6ca47bd',
  vampires: '46a0d7c03e04676b43fe4397685f2ff4fb997559ca7121a0db2f19d6caceed08',
  priestess: '626a0b331c61d1249c4b18024e0d041d07ca613c3683cf7133d6e4a43c5c7485',
  'sacred-feminine': '027b001ccc18478e809a80eed58d2b5c3a27eb32c890f43becbad12b2f3df14b',
  god: '9227ea6bd7a2c72d28352450facf76bb9d73153a1f2aaebcb19f638967eebe40',
  'rope-switch': 'ded7f509a777dd9bb4ebe7694414b91a93b3b501daabd647660cf77bb56a4a18',
  'rope-goddess': 'a980bf43dd80261ce20fc5d00ecb0f81ffe1fd4ae264b3ffa3a679dacff363db',
  cardiophilia: 'b85b6b0bf0f67eba0b84b6b549d5b62233f8645b56131db9ab0195cd563f1848',
  'cake-sitting': '15b1a0453e2f4f092dfe390ae931bcd673ec0a94adaab8948b82de629c307978',
  agalmatophilia: '0ba39db833ebeda61c5e3533aae6eda21d76f7eb3d48dc518ebd7eb3e49fcbf4',
  captive: '104ce755824836632b211044c2cdcedd53198dc7e47d3555e1a2134675fb838a',
  alien: '270b4ca39c89fa7bb1178157c7ed0958c588ccd24e63c423ad67e938f60bb490',
  empress: 'a617834fc401dd59ccd0a778515ecf189b53ab9f1eb069098e151d2919c1b40c',
  lion: 'b433d672b064e8d5954b546a09276c14e9020f86fe8d34f353b57a4104d305ff',
  dragon: '92a0ad2c31eda84fe92011b6187dd528e2a99884d72323a9411c607e8fd94eb1',
  fool: '12f03c1c0f11c8a96c3c00cc32d9599baa2b6fe622dcfca5d5f657bb1c2230b0',
  'electricity-play': 'fadd98045858e4177a2dba260bb16861e65bb843c4b8d1104e1a3ed3ecb91a43',
  'scent-freak': '6b0bef6b8e22b4b2dc218078579ca9998986eb5552de36b4e6ce7c2ca1fb9fd2',
  trichophilia: 'b0fec15b31a6c2f7822e808ca839ba7b6f7cf84b93fb4d18105e7cc4a82d3e94',
  'rope-top': '93b79564274edafa87481b4708ca92dbbfe545efc193dcfdc563cc0b739ee2f4',
  'rope-family': '9ae4ee9926efc5e0e72c7ce7a806bd72f5f2f8d191b405a5b8f538bdca886a59',
  servant: 'c8066b1cd412e383e4c4e05a1576b13cb38996823d80f808051cb23b26a67c08',
  housewife: '1463e8412a8fedfb244275281779d5b85c77cd211cb52372421f808fa0e50fb9',
  'findom-me': 'a88d6284f7905c5094bba97fb08046bf18f260d7ab0596ffa78c2ad6c54048e4',
  cuddlee: '01727fa9a2b0615ceb5095a336f15e0f0534ce6fac26e16b17448764dca53fe0',
  'whip-wielder': 'ab12016d90974b9a5e3bc3470156c61def702cf0291f1092cab397971a37b614',
  'lgbtq-history-month': '984437f45e700ccf2fd5d2c804621e2ca2a9953ab3fe7c78661d90892f6eb1da',
  'homophile-movement': '55e307672688c8bc2da704305912b7633cb3e93df0453808d42b1f3406b9df22',
  'dance-of-the-forty-one': 'f669ce9dece12cb9cb9d1fe21439ff660493290710790c676499a3964ebe270f',
  locktober: '664078206761c3334e584be76ce3702cdfcf5989015741c02db1e6753d0d800d',
  'gender-mainstreaming': '6aad4d05a9c91d5d9fb5a74a4d087c4d0288c98e8b868bb9c49299b8a48e4f80',
  'sex-witch': '74fa10e2683b73f4cfbb5f72a575dbc049f14dbd81136f7e2038edc9c20348e2',
  butler: '246b8bcbbfbd9e8baaef690d814561f0069e53541b95efe853783254c07517bd',
  'key-holder': '8f0664e5a9214c0f258c977d18f4d5db42e433a33c4558cef86b87e7fb85f82b',
  'chastity-key-holding': 'a4c22f02136620d69775e1b4b3ce473fa7a37b2b9bd1149b9a199301d4e24611',
  'chastity-play': '86a711685bed70ad1754dccd6ad9b0b4e3864b373ab100eeb9f34a581898e4a8',
  'self-collared': '98dc3655bd01f7cb067bfddd740df59151a71bfaa2df4991fe162fcb66836628',
  leatherboy: 'eb3e43a185b05ebc996e859df5a8759bc6723017c9985b970c80f34a594c8f1f',
  'service-submissive': 'eefe876ba2051462ff63187f942b97eeb04c21596cce13547cfb0cbd6c058e04',
  'wax-switch': '5da56e2745b4111477c7387298e681247939d9aaf0e5bd5fec6f2fb394c3c98a',
  'fire-switch': '3b69334bee146f829eaaa078a4f908cf7e62855fe6ef682c93cfa530f1777556',
  'munch-organizer': '7545c9c633707c9cb251f120a99aa78f49937676313e7b392c4184b7cd336604',
  cuddler: '3b57309fafe4dc0fdb24e8b0ab74bc8d0d0e35fff22cf501c298897cf36141ac',
  'platonic-crush': '7e4afadfa38dba712086164c194dddafdbc8247670ee64285a783fa7f3070847',
  'pay-pig': '371c5c8be356440969ab5a1449f892079b5346e1961e87d1b44f1b7d4f47ffbc',
  'scarf-bondage': 'f9096649c9ebdedb829dc22d148d4d717803c18eb12d68ece775ebc672590fb5',
  'chaos-rope': 'f45ebc28aa7cadc5a3c67e928ff1fdcb759ec7d018285efc22af6e947c248094',
  'posture-clothing': 'b14d8f8abab168fd869143ef2ade0208fc40fdac6163d619ab2257fda38afbd0',
  olfactophilia: 'd46620712a8824fdc891684e888f176916e527372f1cde84efa09fe32b49c3ac',
  hardpoint: '503b9351a9dae3391eae61d4aef678db11393ba19dbfce891274e623dec2f9a7',
  'duct-tape-bondage': '923655885fa523e60a8162423738e6963eeecea34e47464f454a656265636bae',
  'heretic-fork': '970b30630c1faf901618f42884a21a9ee5d6e42dc043abc0a3cb9fc911298c4b',
  'nylon-fetish': 'ff34b8c7d58ce5d61556f379d4db962e41a808bd3b85a7b76b78f7be2d29cb96',
  retifism: 'c282723ca02a2e3a67a88f826d892b25976784690da6dfb75d61837257f8fe1b',
  'smoking-fetish': '16fe22147e330b29a4adfadd60f77382aa21630445384b9662bac84c195b8aca',
  'fur-clothing': '7a67872016bb16d1ad04951f6e745ca6b43c214362e82e81f60c2c4d004ef1a9',
  cane: '01243b72013f1612df295737c9c7dfae4528f3e11035e54e29cdc4be985a9285',
  'whipping-post': 'c672c9d93d7551dc7f12ce34d193195d948f2d81c10d4e7a176ae5219269f15e',
  chauffeur: 'ca2e193d82410de38230df5e9d58c91e58d50a46a918f8033cd55b8e79980260',
  'circus-mistress': '8d751c6582d523b466f6ae09528af9eb52a3fc31aada6ddfdde6edd2a2fbcc95',
  'evil-scientist': 'aefd2838bfea18ec88546e106f3c33536091c8a80b716d2ed1472d16fa0c00b8',
  'leather-top': '31ffb9c0e04e7a9cf469ff68eb2b13bf04629a98254e77a9007584125419e902',
  looner: '865b76600108121f448a284d9556c0dd1b58161695b1b0d4bf3c75fe357b1d1f',
  lord: '94fcb8dbaa8740b67c512a1f95e107ca8324145b6e5642bac667359d99cf1efd',
  macaron: '8c68f5037037072bb11e4931cac009f26396e863e5965e32aec94f7bac5cc418',
  monsieur: 'f40801794a2dce599cc472d7bb4ad2f922a8ac1b25e69be89dbc1f57e27e0419',
  'mouth-soaping': '5fd87efd226d1c6f9c5ff316fddcef248a2404d91b7d91e11c43af34ba09bf64',
  'mummification-top': 'cab891a09077c9ed3a87affece018e53274e7d6d594f76c6383a73372cc1d4c6',
  'pillow-princess': 'b39a096756705ecf4071f4e1747f229a69ede043eefb0ccd114420917a9d1d3b',
  'pillow-queen': '002482168df4ac4e59ea2accba4a2e661441ef6258d141943cbc8ab1dd7c44fb',
  sir: '32e8defc1245a36a125e05359c10932d3404e15173cc6192f6849b9ee3395d8a',
  tickler: 'd2ce67379d9e347764fed32bfee5a54bf1f3cff9d2089d4c753b36a3363d69d9',
  voyeur: 'e0b15f9bf5543060490b8c834d07a7bc7278b0a2d45dcdb8f7fe7fc2c3e4022e',
  'homosexuality-in-pre-columbian-peru':
    '512e4d84ed7e968b824456ca1b3217a5fb122a713bd2c710fae1a6479881f9d5',
  'asexual-history': 'e460346428fff00272694c4d8b475849521171ee0b00ed2ec340deba173e547f',
  'bisexual-history': 'd3ec4c55a78c4e2c3f02cefc5be6e7681324356d52cee838450233ed329a67a7',
  'the-hanky-code': '81f50231d6509c75199bccff7a5948a21d9cdf20c227dab200a6c4fdbabf4f15',
  divorced: '8a974635380b069c93bccab40ce077f1c123e39db15369aab03c3ff80cbd6730',
  farmer: 'acd758688f8f1c1ae58fddb9230e7b8d0c2e361b49bc998f96bba85d28305881',
  'high-protocol': 'd7674dab2e8f441c37e9c5f27d308cc3f8670eb449ef89bcfd2e125dbf8922b0',
  'hopeless-romantic': '0cb4ff010e82bf7848dbf8afe4fd44b240d803aa5cd3441fa2f2338659205f98',
  ichinawa: '07cab2af8c9706337e2ec6467e6d4e6d9fd2d86c59c9095747a5e1feb95547ee',
  knight: 'a8fdafc2e1ab7a8fd945036893751b36a6c07496c76a81f63584b351c672901b',
  marionette: '5fa674f968d12f55c227c6d49e2ea34bb66b6a225dd2ac5f699749b209d06bde',
  'morning-sex': '9ceec5c884e42cdea53d7935a44d2238fdc4132c49bb4e7a25852524a95c4160',
  'percussion-play': '909b080cfdaa4e43b8b15b52de8fa42c2f1ec117178ebea34695083fd29ec487',
  urinal: '6a283e070c4694b6e51ab616e10728aa65e474840c62aaecb5e096862710d2b5',
  'don-t-ask-don-t-tell-dadt': '740280b39fafc5c11d3882f94d6f82404f24c421be53ba7faabd36da28896bd5',
  homophile: '65ebb2564035a768991a8f70499d13b858cfcf4a2246ceaa82f37bde72db66bc',
  'black-queer-history': '9e07a0d8c9db619cf006eb70f762a032753e7b97a8e7250d7656a1c96e41451a',
  angel: 'e361490d89f251f0939a9fe05ee7f23f56f925bc883d05df19ee86601bbffdef',
  shackler: '908944087625f9a9a10d8dc4454dc7396a158569a835479791952bd3ba0d8eb8',
  'leather-daddy': '5b317f7343560f65f681609ff1eb0288719d1d19f2b077967f9c9bba31ec63ce',
  'leather-mistress': '2f67dd90cfc09be4235b6afe4ee88cccef40cd6e16f3af3635f24e9b1d030941',
  'cervical-cancer-screening': '4dbc830edd8fe89696d819e58969ba65785a20ff28e1bb7d0fbb4d449aa99212',
  'fear-of-commitment': '52ec0ca1deb67987bb560d672e5e456fa74ad226f5262f86732e92a0a9dac88a',
  'gender-responsive-budgeting': 'd1475bd22b356b49163f8b9de8977aefdef947647585f9e208f23d3d4ce32d3f',
  kinktober: '382e7f1dbfb2dae09c3d2f85508c72ab7df0d727307a67ceef551f692033757d',
  munch: '5e601f41906980ed4520f37773de4ee5a22fe6dd20efa32220fc4ed93a71c5b2',
  'new-relationship-energy-nre': '28e0cd41e4885eb2227e81f02cc700a28b6cd05e915d8a0925e2bab983b58d21',
  stonewalling: 'fb50a7a011fc59c76145481263ad60009874844c5ce4a23f5359cab09ec2ab6c',
  'aids-memorials': 'f31bfa2be9e0f7c15fa25415c365a6c54fd3d31f96081f8172c4b78de12393b3',
  'section-377-india': 'e356303a82e16773e36b0af2bbd296b3692479b174c770c7fefdf7bdb0a1a8ce',
  'lgbt-history-of-germany': '6456ecbed47373815cdd5b77da37a912ecbdb61fa55e6f5d248e1f452c578022',
  'florida-legislative-investigation-committee':
    '72bee9e91638f4745749c02ced3372023f4221320f284c767543c0be1492451e',
  'homosexuality-in-ancient-egypt':
    '249aac471a29e0392133f0fa1af0a40690f6af802e81200e19061a6f9c1a4f6e',
  'gay-liberation': '98f4b76f63b3fa341c876dad2c41d0cbcaad96cf343d39b0038e69045157e505',
  'leather-gloves-fetish': '3df086fd785175dfcf6e26276779b869b9e3bf8ccab862785fdcadc21c5e13c6',
  'cake-and-cunnilingus-day': 'ecdbcc6b77fdbf03b7c241220e6beefeda686f6571231d0e5b4815a7bad66699',
  'common-knots-and-frictions-for-rope-bondage':
    'ff43dfcb7d9b83be354eb21c9092cd0bb8b763efa099e95a9390d9c2e9aea260',
  'facial-feminization-surgery': 'd65cf655880480edd67b5c58abf305d2b7e372a2447bd599254170c439d1630f',
  genealogy: '9d0226cad6989ea795440825c1ca6e3f87141a1340988e1782d55b7a563603ce',
  'hear-me-out-cake': '881d071c562037890e9976adf4c56d3e29294ce62bb8eaa72a0e527b02569e57',
  'homosexuality-in-medieval-europe':
    'bb0b0b49bf50c0d893d1515d40333a0dfe978d3b21fe7140456d27999fb534e8',
  'leather-family': 'dc3277b8172a92fe858f4983edd9d635f44139f0612d0e6dff02671eee8e5fea',
  leatherman: '8d1f051d2014c68afcb72a49acae9020fc872f4a6aa3fd00b47e7c0d7787d136',
  'malta-declaration': '1218e685826417b05d580ab77e9725121f1bb68c52028ad11337760368664661',
  'mental-health-parity': '0a45edbafa929ad883abedbed7a2f66ebf2b6cbfc9e1a4842de262ea44ce833e',
  'rope-social': '98df31f0b20909302457414a660fe762a06976e253ce71ed5a44ad9e59e08da8',
  sologamous: '352cf7482eea1e20cc4fdaf438684ce4199c6ec920c4a14027ad74fcfa9b6ce9',
  'steak-and-a-blowjob-day': 'e70876dde8121fc30117be856526305a3f2c4666a1f9f3910afbb48ca57030e6',
  'tasty-nightclub-raid': '4138e683438e12ddb473ae1bc8e41150ebc9b796faeadb79bf0dfd0adb409257',
  'leather-lover': 'fb1d358a3f6e2cb5cb7fa49bab955cdfd87f00f7360b3012d7ea122832603abe',
  leatherperson: '36d74b0a3bce4fb7cc1f662c642fe8f3982da1c656b923e6efa4c79e5542b57b',
  priest: 'af2cccf3b1d41aa1216cc9adce3790e8a03e93295e73d37f56c485d39ef79f46',
  'sober-kink': '07f4580219f607fd380932b9c227264cf324dbe65cf07c07ed6ff4a7f0ac8aba',
  'anchor-partner': '78789d7985be6e16038661d35888a2551ebf086a9bf085c99641ea8379647477',
  constellation: 'a38687abfabed52e28057e53c577e3878f24155732024790cca9135ec8a2c3d5',
  'cowboy-fetish': 'be907380965df743bc8f58c3a8b8bf6ade368e391063c5f566f153315ca2e15b',
  'lady-of-the-manor': '26913af4d41ad3ad464b063533a162feee171e220baafbe05208260ede537dad',
  'long-distance-dynamic': '87a5533ea5734fc489effc8602e34d9af561be65607d1f03adb8d6436c055933',
  'nesting-partner': '7c9780f21960dc106edb840b1983034d99493eca2dc151e1aa921cf80a53ea76',
  'plumbing-fetish': 'efd3997b19965304066b9208f382d34566c36490ecefdc9e6870faac3a1fe1c3',
  'pony-play': '38d8d4a75b0842057bc6b971ea8460d15fb9853e19550e064492e4fc727173be',
  'satellite-partner': 'caee818d3e877cfb7b1c5a3d1021ea5648499d18676bd71c71629ec837efd155',
  slasher: '3c4e0d986b4f5d4ea428ca195ef3c6463b2122f623d30d75615ce11a9288c90c',
  wizard: 'e50596c0ad2a557f4e537156cdbd17b4d5ecbe100a1225f8082d9ab3ee162400',
  zucchini: 'b198223016a4ce3cda80e8e6ad34c696a39a8820c5202e3894d7cf494e9b570f',
  'aftercare-buddy': '9f033c3d4e4b744375ed2d6b5468993b73ad448bd746923d28b7cbd7110e5e75',
  bootblack: 'be9383a5469f6b6783213f73bdd25a1ea75a81904073dd6a5fea85673a407219',
  'cowboy-cowgirl': 'c792c23e6c75a8324d676a93b233d67e43af743601ca36118fb9a606f4b8bfca',
  'domestic-service-sub': 'ad78078c91dbbcf425d3fb3e6279b1abfdf94c83779ec994610ba271a7f9d58a',
  'escape-artist': '2287feca3681eb2a45f5547d4316d50384beda2a2c0cc7382c557d0227c09008',
  'ownership-kink': '9e150d6c2bf4aca23f7e91e2b81e6b3f35976306ba548f0dc277ed1cc5672a64',
  sovereign: '903edb9a44fe5cc42f6ab73c3d6062e4b20d9c7c8c657f86404e1ea552b957dc',
  'bottom-surgery': '13b6f241de2077f52aa46cb20ef5fce7cec42f6801c4f36ffe4b45b7723e2aee',
  'breast-reduction': '04e2391a8e8f9ed652eaa1d3e14fa25ce84677573887168f0b746463b69f4533',
  'breast-self-examination': '6004d0ad3a7af61dd73f671400de686a17924cda122778de291099012df6befc',
  'cuddle-buddy': '89ad2472a1e11af129adbc0ef99841aa92a47638f1ce44aeeba1bc85d309f12a',
  'kindred-spirit': 'a76d70e701a0d3892ac91f629eefc970ffa0049dbf9d1a502266fe355090102f',
  vegansexual: 'aec9895350decd33af2dc4f0465b14a7c60c73265791c90f38b580c42ffb3771',
  exclusive: '027c8fda5d9dbce032ae14fa9911056b540c51bf550e6ad06a94997ae2d36b80',
  romantic: '19124e33215d0fc895dbc8005f9d2ae2689c0432da304637375a278036d738ff',
  soulmate: '5f9d6bd8edd95ac0be21c910a3f2fe9bff5b3514b5eaa3a8f43026ae5f2cd3fc',
  'assisted-reproduction': '71a9c24240f8c2f0309f3121e0877c797733eaaebe8800692028e2c9babdaf7f',
  hyperfocus: 'e48b80a689a5e8edbcb824cebfb5cfdb5330a5b786501866a4ef26bb898aa73b',
  jealousy: 'ef0a1c4d59349cc35e70c1c247ea7033ada310894b87dd0c437f94cf7a63d8de',
  'restorative-justice': 'd7dc766821446ac3661db72de1b332475eb85cff12371142674dda1f9385a338',
  'shiny-clothing': 'bcd870239583a99595aed56de2dd346a6c265e212c0de79e9e5b5dab8ae84acb',
  'supportive-therapy': '65dc13f71ef4a051c66b3b404d76f32a02cbad94489180d52602e57562b253a3',
  'widow-er': 'f704211256bbf10b8a395b998b8d18302320dd83a3e492de238b38bdb9a18f7d',
  metrosexual: '65c0e1e77e261d7fd985f18210d83cc89302280da667fd770000f337b9534b41',
  'crushing-on': '7ff1aba2993811a966f192e4c9f1bfb98ae327f9a54bbd851a7587b2c3dd1b3f',
  'fertility-counseling': 'f002e8ad31df5fc054fa8e6121aa5db175650cdfa3eae255121c7c02e247ba93',
  'queer-coding': 'f24d232da0e06c305a60ea7e980cb860f6b1b28f69484135f54b9277bd96e453',
  'kegel-exercises': 'fc48921b1dce48ec9bd2ef35e4dac61bdd13228ecfb81729f682a4525208f249',
  'queer-for-queer-q4q': 'd345c616587e5c3377f36615e18fb03be66bcd44864277bd404f658b555b4c2f',
  t4t: '99070e77a142666ad52a809ba24cc91afd9319572c315b4bf7d835c65577080f',
  'vulval-self-exam': '10b3d62878f41f9c9a873e26bbfd92fd9bddb13706d867faca550684ac4cfa62',
  'mental-health-stigma': '5ca0726469b8e8b431a0d139e08c5269f14f16e6765fa01090c5dde2cc4fecb8',
  'lgbt-linguistics': '5e5f2170d9c91ce8a056396496d5ac21eb0c703443c7bd97cf1706810432d320',
  'sexual-fluidity': '79d91325b386dc834277a2e9c0a5553831926d1a299cb75d49c3f6cb55596f9e',
  alliteration: '2c45d1ddfe9277203982d35cf12df1cc8250a054c0c65e5612f823a462cf569b',
  bonded: '192618d4a0216743dfd5f0336b2610570f089a4e33a8df460732b0bbe7a0e164',
  'ethical-non-monogamy': '899a402ec7dad854446fb5e6aebb1f6bfee8ebaffa4d1596f818b8f49c9ac812',
  triad: '0c4fdcc84f6020449c2e780cd3b6097691696453f3b8d5ea2a05b3ccc044ee39',
  'compton-s-cafeteria-riot': 'ef2d0c5b34e22e7512837ca4f0b4cd468bb4630e2ef8f06ae22d1c516885e703',
  'mattachine-society': '2b68a15559e3283ea749f3540cb7fe34bf13f8f5a2c15d03eaa250dedfc7fedf',
  'yogyakarta-principles': '873410c56e7725d2d4ecfee7f96740a043a185b8457bbf5b03b30ec8f60b4985',
  'international-criminal-court':
    'bf8ec1b22eb28af9190eaff4bed991d93d890087d29997ecafbf0c7a9db7b5c0',
  'benign-prostatic-hyperplasia':
    'aae57617ae507c7e5c9ad6e17f05747acbc10bbd8c792b46fc0a9b78d5561652',
  cervix: '3c90b85ded789cfde44d2685e48f8c5853ee8c6fafb694b54a407861a0dc2f10',
  fibroids: '4fa179f6d015389228f229e8922f5b5b301534e0ebe9d6ce22581fa2fc7012b2',
  'prostate-gland': 'f52ed5019caf3d3557e40175a90421a8a45dcfb1a5330030d9e8105a0cceffc5',
  ovary: '76630cf15a34ffe312f409e6a89a76d3f9563077c471f41d0b46a2224e00d6a7',
  rectum: '2cde88a4ce4868234a978f09c4231caf545f1ea781cfe688a13a9a6827990fdc',
  urethra: 'a400825144b6ef3b1fff5b60c4d76623b6962e2a142e608cac18e7c2a4ec34d2',
  vagina: 'f0d0b61de7f89ff63967617ccfb9c1e053708316621ac949141b8e5f2a295337',
  vasectomy: '8b6eed79cb6f913b875ec249a638e172d61233a508545de3223b6f0da255e2c1',
  femminiello: '88926d7bbddc55eaefa39d5b90defea1c8bacd38efd1dfbc5dd1de7138d58e1b',

  'east-berlin': '0ff0e4d8be8dc1196345cc5f4876841f095c3bcf32ceab0dbaf5575ff9e4bffe',
  hedonist: '254a1bc1396373f2d6de7f8474056ec73603305e098d6fda96f0a0c244801189',
  'leather-pride-flag': '92acded43b7f9a7b5e32be379ddce4fd0de636509e582732b0beb56321f3a52e',
  'curry-comb': '0ec3426d089df88c0b5a6788d24eeff6cbf25135735d95c1e66cf3928c07c905',
  'free-love': '86d7fe4e7ce2549924e580d69558c4f7044371abe8f8c549c75bf55cad60087e',
  'rainbow-night': '1a3fb847334cd4bbf6d7118cc0bce8004af8c4e2ce202c1bc5dc7799ac3d2167',
  'lesbian-history': '3a9b6778708109ec1942b9b079fadca1446abcef1d398a6f016e26d8ad792d39',
  'bar-abanicos-police-raid': '1aa8d143d268edf3af6f47349d6f1ccff2bc8174e17e7b1af80ba9056a64eded',
  gauntlets: '78044918b9f3eb18985399d728540a8ba8e522f53b11922de4bb1973de8d8421',
  'rigid-fiddle': '2921b4e0a987d151a128b7fbf2850acb262ff09348aa9b4e3d17faff83f26c56',
  speculum: '8ac8b16a363e8aed5cb39494d2296da02507ff60902ba1dc2732931243fbded4',
  'urethral-sound': '9365669f95cad29cf84570f795a65e115b822580e79d933449075cf528c8e9f0',
  '1cp-lsd': '1a51cbdad048ab5a8b6d56db234a8acbf1229252eed98eea9e35a9d5dbd9214d',
  '4-aco-dmt': '5b9ad73e6842be047bc7478a6b000d79bf655c183032aee4f4dacac70e8692a6',
  'al-lad': '5cbda30218a04a110f77a68baef5ac2ca5a5754ad979e506c4d4bae3c06310ba',
  'jwh-018': 'cda6c3e57d6d9fd6f749250d197594cfeea32f465990f9fded89682fb7f0d9b9',
  'jwh-073': 'd6e167ad2e9ea04ae9ff49ba96c4869e3fbf25ed7432cc1297c0668e864dcc40',
  lidocaine: 'a9e5d9e29d06e4a64e24007fce1dff94a85878e3551512c76eaba7e990dc8dcd',
  mdai: '1cd9367652f576b4a6c23268013af8497410ecf84876fdd9d8e125f9a426486c',
  '1p-lsd': '8fd6db03589f436690c020db4dd54fbaf730b17e96bc7da0f67caa402902e388',
  '2c-b-fly': '43043b8c066f4dc682faf214008e9b1bc080de49ec244153766036b5111fb0d4',
  '2c-e': 'a1d1b35878a25717137516584c63a08cf978e470433e45af763f8247bedd79db',
  '3-fpm': 'e247cccecdb8c88f397b710f4c6041b66a0d588c540d17e879e678d875811375',
  '3-ho-pcp': '2cb3c04fe538f56147bc35ccce10dc2e248b1b5f7a211715e176e004fb93c905',
  '4-ho-dipt': 'eb0dda1f71c75f5f5c7ece98a9193c625b6bc473507b8d730c00922a2ea85faa',
  armodafinil: 'b086f0821ca602b36b300dfb5f8930588b538dd58861616b58a13e42c4452f4b',
  bromazolam: '76ee09c25cdbcdd6d140ccc06ea225cb8f3524eb25b58941dac007f44c879e28',
  datura: 'b1a0cea7d8b3de780f74d55523b2b156676d886c5ccd013c58f941b944770013',
  dihydrocodeine: '3e5b657757ed4e9db55dad88ee00a621fc0270eb4f71acc7620e87108a5a009e',
  gabapentin: 'd9b9d137c75ccb6a5de7c6f392e1335a5c32fe3a14d406bf0e8985e1951afd3b',
  hydromorphone: '701ebf5134ae639ce505fec9bbe612427711591b29ec7f3c6ab6288b8ea716a8',
  lisdexamfetamine: '75b7b398c0fbc6902242b79ddfb3843dc99c1c62bcae1267b648425b7c6e8aa3',
  noopept: '736366d3ac1715cbbcbf8b3c623d5f86a13d0614e6541c775f45bd4655cff888',
  phenylpiracetam: 'aa131c922d3c37ad9ace28103d6f2a374bb513a9fbe46caa18316a6a59a405e1',
  'prostate-stimulator': '3e32ed1c6ae6a6f82daed64a8fcdb747889d8be4f0308453198ec2cc1c8844b0',
  quetiapine: 'fadaddfd12af8e79f615146e5e9d94090157657f070d07612232235f11308797',
  'strap-on': 'baa5cde1bae35aebbeab2e422b7399f1c36eb5bcc789590e652ad62a7db3669a',
  tapentadol: '7d84c250b67852deb9c914c9381d15dc26b9bd27020d072cb3235b6795251649',
  temazepam: '597e19f56328c6ff2c2b223da2f91d3f64c3d4927f893662f5a879400a8e40d4',
  xylazine: '8b6e2f7b743d71af9a9e4450ca5b40a696f6ec436067e68bb2226cc75c6f780e',
  zopiclone: 'c51d1ac3b565016ec968e4015412ed5f557ad2cb09d3a905b6fbed35857b550f',
  balanitis: 'f6098c7bab1eb30cfe03b20f6c72cd05ca3ca7fbf1438df35e19c18efb256545',
  'anal-beads': '4de122da17ece579850a472923d9b5a562ce6a786f32dc10ba8d8d9e8efcee56',
  'chastity-belt': '6445d68367997d526613e1c81f55d97482b4c85c3dc52c330c53377afd181ca7',
  spanking: '469212cff4e597d28515f1bffcb7a93cac1fdfb97b44504d023bfa718f1d168f',
  '4-ho-met': '1513a885450bda01d76abe5f97a0eccf71d351003335bdbe5ffd618b136a9cb4',
  lsa: '12615bb04ff47af330b1e4aa407c295579e8791d8ba12424f96615bd4e968127',
  procaine: '4392754a3e6bafa4558f37ac180205043db88774234c666f4374e9914da0d2ca',
  sufentanil: 'd6c071aa9c3f8cce10099b1f2a36a91ca15f9741f331578730fee13a801070bd',
  clonazepam: '672f68765ba3318e650a28430f52250e0d9d121769162a32e7398275e02e11f2',
  proctitis: '68437407a49b0d2be1b6423a1b0181eba989d37921080a695ad49592bb6ca1dc',
  'best-friend': 'ef8cd1ec00a93b9c80d4f48e05fb63ed333f812039c7a096781732d103ae2509',
  flirtationship: '9a7ea2ec1fe028ddda4b6e38735c141cff1aef4f9e56b94af6407536ec4ff4ae',
  girlfriend: '3aa1e584e5a9c18b7a7be122b8a5286ef87b6c67a097ab738482751a283926cd',
  'love-languages': 'f73c8c766782ed1626087f5e82565b7e3297ae514d234ec467bd4432641787dd',
  lover: '3b051cd3cd45c06f8b633de144f67274f9a5623435c2d8a65a14518948273860',
  'surviving-partner': '75a7c29390eaf0c46a74ce9a8ebeb90c7e846b774c8f894fe0f2754062f7111b',
  'foster-family': 'b0c21956b8e7096f504e3c384f165532b49f5805d3a823599c1a6f83bbf1da89',
  'panic-attack': '841c212a90c0ca763fd0ae3c45bec0741dfb780ca0d2318ec2dfd6d99d1667da',
  wife: '0193157cbd5ca0f5b59855695da6351897fc166794e0dfdb67f40841aca538b8',
  amenorrhoea: '1fa19ed3528fd191b492a644d6ec2f89443e88ade251d38e34dc39f26ceaba3e',
  'premenstrual-dysphoric-disorder':
    '7275154e0d0759b615d082a290ed643c8c1a845d47e617cb3eb000684c7e5ab3',
  'testicular-cancer-screening': 'f5dfacb68290913837ee635de126f0e05b3de29c4d9362873b57ed37cdc63cbd',
  'peripartum-depression': '708987395a98faabbfca2706879a552906dcde599997c97b55a98686e80b254b',
  'separation-anxiety-disorder': '9e968ba20b39c2bb9f57805f1826da6a283e021eaf28a062cfff566e9babd5f2',
  dissociation: '3bce2bf5f183a4b51cde3e800d2264f086fc4d45c980f83ea61d47316480a4ea',
  limerence: 'a5cc015b828ef0a8f6be3086269193a0057ae4bc2fdad461c66a5865e4776c5b',
  polycule: 'df3af34830c464114d4e34213547be7f1506fb0a25952c28aca22128adbb29bd',
  flirt: '61fabd905c594b2c3a058bf6760e41db0bd5b93e9f439e1e9fc5dd767732c847',
  misgendering: 'cb4fa29f8e720d788190b7390a12fe9d2fbe41441e67a4d48853168f74947e14',
  neurodivergence: '7d8750d4c871dd0fd8fb47eb4815ce88afea7abb1d4c6db9af9ac7c77054162b',
  retreat: '0e370717a5e614c4b76ea93f8a518d036063300d90cb0bf02db59bc147bd6383',
  'substance-use-disorder': '7fa8552e8d8dc9093c0f886fba632b5c470a5ddb255ccdb85e5e2f7f130fb921',
  trauma: '3e7db3f58fee5e63417acc1491c8346aa10691dbde11216205f423cb784adb50',
  'workplace-discrimination': '18ae9c112090566a2356be08f614f7dbd847ba894a6a94a0be46a6743259f6e2',
  'human-trafficking': '8e4431545c98e4c5f575b9396fb0ad49b16e13d93d2a87b4aa8d0a34fce48016',
  infidelity: 'b375f408d0e3772da4799b3ccfbfc4d8a8e568d7ce7ba6783dac2724824f4cfe',
  queerbaiting: 'df195bb059fffb0963719222994138b75909995742d6b992b58267e8951e5560',
  'fear-of-intimacy': '165b3d1c42d6dabc88a60be9f35e0e42fa0aea25264b54a56d005c29811502c8',
  'menorrhagia-heavy-periods': 'd4d2649be58d5d0b63efb8ff774c2e7f880c89e52fa970905d2dac73cab8beb0',
  miscarriage: '46c846d5ecf158b353e8ca9137042d04e867d0aae2b312a40f1c522bce2a07b4',
  'neoprene-clothing': '476f4b808552ea8c258d37c55a477c234e9a36019566e6f36aad57c9cde706bf',
  'safety-shears': 'c7a6f93cad88d871e565f320a0c05eafbf5a3dbd882b49a411a1093943eedbc5',
  testicle: 'd6bba911c6721d4cba8bdeb01297c93e0f56d5da8e8a519b0ef4239574b4899f',
  uterus: '7ad93991bc1b0c4df75efd34605dd7d8621bbbadd9719dfabf351a0c9b4c8e4e',
  devil: '7213b5212c9f748a3d5a86006c918f49f730190abeeeeb346fe78013f076e18d',
  pirate: '8e59150879e0030af50adde5ce7c5a042daf7589d862a498d333125deca8ee3e',
  'whistleblower-protection': '1504c35e1015280f4a6742308e6dd639ae643af2908b40ed11e7b2eedf2ac51c',
  cat: '943d5ed0eb83021a7d7e7282c3dacc5b14252c4320c4ab8ffd92b5e9068a9ec7',
  doctor: '7c7ec8262c1f18fe176d0385bb508eca298bb09b509b5e49d9268254fb475100',
  fox: '0849f6ac9c1bfc6bd5d43b037451ad3a5f933a73aa54ac0bd0c49511a5c764c1',
  maid: '757cffd9ae46d8bcc22371d51da8cf624b167d39309b9d8f9dc914b8705c9422',
  professor: '04c9106e69b177ec6e44ffd6d7e20be4442558accd8f6e6d898b6ea5fa67c743',
  sailor: '505fdb9e65060ef50732343d4a9fc0ff2863e43322a413eba67ad081fb0801d5',
  boss: '62beee5a489db8c2b18be8fca5666e81b66f241cfd471b8e302cea418fd180d3',
  prince: '73504dbcb7daf6d1a27a9bf240d72e8936372ce3a4db1ea915a2151420653c0f',
  princess: '91cd26c05c1fb8ec32c5e0171f2406eedddd2c4867c057d9cee9c058e2926969',
  queen: 'cf0a0328ced65497aa606ac90a9aa2e3a61786626c62ae689c55abd1904ef667',
  'board-member': 'f150b33c3c494901040c5286830236ab30461a86b82457ab2b358460996def66',
  'hypno-bottom': 'd85484202eb33fdeff8b66c9f277806a003c2a0592e9a4d2716127c7ba9f357f',
  taskmaster: '285c65de0d0d5dbfb0c51b32f2fc7822a5f7bce14b1cc0908dd226755cebeb5a',
  'wax-top': '0d0b37c6c90153e22d7f5a967b6e58eaad3f4cdf002a26d7e75fa5df4a930662',
  ablutophilia: 'ccb37577bfb08338458580db5654ad00045c69fa464ebb80521d2d846d32da7f',
  aquaphilia: '9c4e87c7e180b6cc9110a7da5caa6672f26faea4b14dc684477e7d1c6222732c',
  'balloon-fetish': '316cb8839bdbd25af76dceecb82e3b3685e4df42a6092b532a72b9a68f6e0878',
  'boot-fetish': 'e6b5417ef9234899558d274217a332998a4ac748c63dabeadfc31cbf5e756a9f',
  coulrophilia: '34c1aaf1f09d81d2cb8d59b129aa4646306e0e7f1b8ecf2500ecf9d07c10e3a2',
  'key-jewellery': '469b11b638d4cf12a147e05ba8736c5e2903f0911c2e0b7af98c70b8979b9bd9',
  'aftercare-room': '7285a360d5d8d44b65d546877c5d550acbce8d3d86dcf781f1ba8ac78fd39322',
  'wet-room': '5fdb2d194550d92dcca5597b75ef3447f5506bad6871e7a589a0f1951be56486',

  female: '9f9af1cd2233e1da917f84716bef8cc8cac3e7cd444e84bad5faeaed262f0ed0',
  male: '61a940af27af474ec176aa9b89ff3f019625e67cd501e4275c47b260557b2dcc',
  'gender-stereotypes': '72d5c2c7cd119f27386a0038e2af13769bb345e9f70b476109501ba02a40e96e',
  intimate: '28f88f5a796128c06e31f5fe247fc23beebd0507e98d184666183aeabecb7dc2',
  'sexual-identity': '13eb81d0ce0feb665699bc42f96bbcf8230babd491bb3783bed07c632e09bbc2',
  'family-acceptance': '50af7b8f2095cd153b325126a3f74ec481c1112d511d3b0aea871b9bf512e171',
  boyfriend: 'bdd91c97f5587ace6ffdbed66cf07a6f1bcdcea1ada1ea8345673693aa37c261',
  'healthy-relationship': '15939293e01fd844771b8c6983500c509ffe2bfa0de735ae36bc860bbc65f193',
  cilice: '5ac64b70f06fd9f0137b80e0709eb8a1e7e4576eac59b0093720ba1fa5034581',
  'missing-stair': 'b3136557b9b6ea660c569d90c19d4fd1118333aa8d5a372c24871bc525e1d6cd',
  'homosexuality-in-ancient-greece':
    '815534e70efe559dc9ec17de879695ccd2a09147d604cb43f657aedf0f4cf96e',
  secobarbital: '215899d5d5bda93653c895d95e1438b1938bee47110c00e30563c358ef4a454c',

  'boot-worship': '4af834c3a801f7d8fd9bf6a9e5f0da15fc350411b9e82d5f731f6cb2e9cc1fcb',
  'chain-bondage': '6324483adae05c111d3a7214a15e25b26b5cef249aece9df0183e13046564fb0',
  'chastity-cage': '38c39252fab09ab91eb9252b2c663b91fe6798ea357fb295557f6363b4b8ad70',
  'cigarette-top': 'e23cac4bf9044d15cb7378ed346e89a02196a0289e665bd4c2a7c7af7349fcc7',
  dandy: '946e3f45ede8cebdc62af1365d3f317a2aaaec7eac8c4b27d20eee0f574596f9',
  'decorative-rope': '8ccf28528afa6d2b86fc99fd3170607e38366591eb608b472ecdd2b8963b0069',
  decriminalization: '945e9e9848873ffc900e0c906b87bf02af586033da00c0213658d029a5a29bed',
  handfasted: '83a1fbc930e1b4b5b9bafce7f0db7e8f2815d50724741d885717176e0d106fc6',
  hermit: '5d846b986f8dcb92e434e7c694ef7fc4d8b99d1ba6c3d55605d517b3bac10228',
  lambda: 'a5ca00434b857db2fd9262086248957d000b64b823f8f03bea8c5294253f803d',
  'lavender-marriage': 'a218342f6437c37a1639b9728ae45c9310605f9d1e2f49add540e9e0aaa6eba3',
  'leather-fetish': '7cf6d87419bcffa7d3f2ce298d7d6af7827aaf219e699a37fb9cbe0d41eb270d',
  'leather-pony': '572317789ebacf64f048e2ce75534c9a2c56f1c48fdcd8eed4843382de7b727f',
  'life-partner': '3dd9f106d1a411b323539e7a0d5a94c53007739665e110b5455e572227c3cfcb',
  monogamous: 'eaa6145b184f5ad28208a2dc2482c3d68bea10df817a1d08947b9fc134c12c6d',
  'phone-sex': '14dc0211842400167273b5961e37d991a087434cfc35736dde7ad2a55f16e555',
  puppet: '3c25b0f35cde26498b9ba90a2a3f537761ca1cec9d7369440125b40ab1baeff1',
  robot: '137e603228f85637b68fdf2c0bceae50b46f2ba106e57c9cc45d7a1fb01834f7',
  'rope-bondage-terms': 'eccfe2035c9967cc40f8a65efbe8254a02660b4ee1dd16fef6254e2e7f04cc34',
  'rope-bottom': 'e0ee1a8adfd5d74dca1a6d8b8dde0e1057d9cd0165e459dfcc26680d2fb35955',
  'rope-jam': '1a9f6604e607d417e6838fd4708eca63cec039febbf2a4be9643ce334696df87',
  'social-anxiety-disorder': '4e3766b40e9ab2d5704502d645f55f180b1945c1e89282af1f00a7c3307fa851',
  whip: 'c9d3f54b04a59271c04df07f9c293c50f5fdce6041c4e7215d91de0985c15684',
  'white-knight': '7e3931ea596818ce80e0d076575c5dbb277714d53e1ea120d3106722ff5c5e7a',

  bromance: '0c55e05ab89b7383712f68c4fe3367a5d5397c8b288228e1315bce637e1b1840',
  companion: 'd0454c4c3f36cd191b53717cab104220a8811e8fbd53583992b96e0ad991c434',
  homosexuality: '39c48d707f126bcc2499de93e9bca5ddc568a6bf8ba2f0c600ab06a066051c68',
  'lesbian-feminism': '5ec0f799844480c153eb81522a2324b78c8e87e1df4a67b2595783c19ce00a59',
  'minority-stress': 'c1d15395324bd268f4428acb493361a340d56505adc65e37b38503b2abfbecc7',
  oppression: '26497f42010b8282586b0b05ca077098e296d7beac63ef2c7937533dacdb8e2e',
  relationship: '66637684425dd8e75035de27e557a4f62bc1262ff6e014430afc49041db9585c',
  transmasculine: '051a277faf205c9a0f442bf2fd7bf680b71901652d0c762ac528892d6224428f',
  cruising: '0f5ab5c450cbc546c310b9f2f592f5305638f1dc0f5a6b3bb7910ad389b7497f',
  melatonin: 'aab5b6503903476494b2420157e2fbd9d6804a434d03001a195c406af079b433',
  'jennings-gag': '2617b2349acc4d788d9729a5bd88bf07608713216642c27595f846fd94daf2dd',
  'spanking-horse': 'a87e17445e8efd5939862c6e861161b21560a98a253276dc33c4c57df42a1aca',
  'boston-marriage': '0458d5377a40f076539a40f71d3f663faa11b876e40836bb93cb0bcb990a7761',
  'women-s-liberation': 'f33da119e0a9a29564f4cd07c7060464b7079e707b6a6ec5726fabecf535f1d9',
  'pride-history': 'd8d069be2a8c020d342134a83004d4b2a419af841db3d5941e7d80e755b0439d',
  'homosexuality-in-ancient-rome':
    '659dfe8d80b192a470b9ecff66237bb12517857703b4af4ef56918f60f1a3013',

  ghosting: 'b863ba77c67624bbbeb1a1c8037239ee06652fef49a8c91992dc54aa1f805917',
  tiger: '5e75e92217b4a3b4acbdbe079777f1855886872e52c197b00fcdb4eb250c54bc',
  deadnaming: '6b9d4b342205aeab105526fa64b90000ef27fe67a92bd23e63657f03352a19f0',
  heterosexuality: '77e029f9f41455d150ee55d8179b5938da36fdd675611cf3d26eb635f951bba3',
  'testosterone-replacement-therapy':
    '82f31b0421b960333ac2750bb2317a7e2b6f7b74151392979248671729899ac6',
  femininity: 'b4dbad23be027801f6f15828cbe99ca52302e05bddbcc6e31059a2625c5b33f9',
  'don-t-ask-don-t-tell': 'd83c562ee0fecc6bfc76353ed086e9a7b49a5675b11fc0d2333e2c08dc1169b7',
  gatekeeping: '7a831a7ce93b9c098cc04bc2d0eb6f8117afddbfbc5c11112e33f0d8efe98f12',
  gaslighting: '0b97357803578ba3367f252f953707fc587766d61d859c9fa124a04b4c7f8cd8',
  'red-flag-green-flag': '1f3758917744339223395eb63c0571c81bbcb3b739d03ac01fe93847aa627469',
  'panic-disorder': '42271f24d10926c260299e146f3f0d2225884bd4895c952be6aa846836109651',
  clown: '9f13fd954e63a60b68e2caf6fe24fdb208f7b1dd65bfee0bb3657403e59a863c',
  gentleman: '57f7004c321ec607d55535d22b86546146ae7d9ec68dafa6a45fa1cf55a249c5',
  'chew-toy': 'eb7444f757c33dcfc174bb150ec8ab60d8cb5fc3412d90b6727d7d4657937fdf',
  dungeon: 'f1cc054090f4330411a9b98a601c449cd285b653ee29abd63753fb08688d1319',
  'fidget-toy': '853186c59ec70cc9f323886686ecfd7eb7f21ae845fed8ddf1b339a21e87058b',
  plushie: '1356edb1013e38a5ed0ac9fccc42d89c0e78399e5ddd4f6eb651cabb6fb500b3',

  'boot-licking': '8aa2755e6dfb7bac5b561e1447995fac5e043ca9a8a10872957069bd0332fba8',
  'chain-switch': '67aef55da0876f7f15bedc4774d9bfaf0739f73a50b141e9c546fe3d41ea2f34',
  'chain-top': '5f684040a214ea6886decae608644b24ab3785ff2b00553c81eb325dd69dfb44',
  duck: '5a001bfc278321ee2fb3ffa07b479baf5f2465f1a1c2e988e1db66259979f7f8',
  frog: 'a090910ef55dc469d90be6dfca6bb3da5251588fd5486d4790f0599bbd9f7b20',
  puddle: '213c5cf15595a3604c649f26a7acd849e6908e37cb64ee9d7398887cca6e4e2b',
  reparations: 'c031a27883861b62b364de7510f59b5dee42c13f48f0eb9f59fbe81e522d3aca',
  'rope-bunny': '149cc8dda5afdfe62c5bda46ba82a5926e809e45455d15e50d877755eeed0608',
  'rope-dressing': '07b2a739695fede86f568625475c9c68d351092c02a5331b3739b0ec9634789a',
  ropetober: '272912c772b5b6c09037aa806719b459fc3ec29281c620d7790f1f9e2b3d3317',
  'section-28': '1f5843128b6c463a8f9080fbc0cba5eb16dd87f72bdaca7d8ef98939efe6b945',
  theanine: 'de467357822b208928e4d63f4bf223a93fbdef6cff0decfd07c2a4df45b5fc87',
  auralist: '46af0f344bff47fdfbc88a5514a6e3d512dfecc6229e3b809eecf589aaae7d05',
  'fire-play': '318725003648bf21bb07e15c97f130e2a058dcd6b3a88fc8dfd47db3b29fc40a',
  'open-marriage': 'f0f8a56509ca9289f4114888429873fa6c669e4ef5a6d25b79a7545d95ad8196',
  'white-night-riots': 'e8502249b1a415c241db41fe62a1c21677c427590fb90985d85358c95af407c9',
  'operation-soap': '27178a4d3d43f32b839a4639599256bcae4f808e880430617917d7a187e2537d',
  'lavender-scare': '2393fc9b930930246cbeef89e46a4829e86cd79e870b9e080c21adbdf72781ff',
  'gay-liberation-front-glf': '40ad9eb89287d8bbc8e6be3367c3f5ec6c64441260f2d749e56349d31fc143d0',
  'human-ashtray': '890dcb17af273e89b92fad4d94aa6eb855421b222ec3ec0393f3ef90972d6a0b',
  'wax-bottom': '2afbbc294ea5495c07685094485229e8b13aa8cf31b72096560ae4b8ba9bab72',
  'self-efficacy': '308c82dbce946a0473d0e08e817a623d8a79375510f0225116b8b29406d9cf4c',
  'needle-play': 'd92cd14a7ae198a762de1f7064f8a31ec037eefa90d682db80a378d3d006af5e',

  auralism: '6f11dcd5e4f5ab934b23b046a7b32fabe37ae0455f289055a9f53664ee2ea4b5',
  figging: '8f4f5a985b5b7ff01d033fea86c3eb0f9af717234932a4568bdfc28ffb0b7941',
  graphoerotica: '5138afec3d26c32b4d95b3e9cc09d21933d1e34fda474876def45a2232e022f7',
  hammer: '24de2556158f3bb96bf5e2f9c7698b892bab2c6010b335808ce0a5bf2eb3933a',
  katoptronophilia: '241c12274a5884bf9ebab66eee075dc83bc4458537d450ae606120e3f4c1dffe',
  melolagnia: '301ba318c363bdf2bf08c49364aae04a0b65d433c2c77b4df5d5e15b5d94b364',
  psychrocism: '4e54010a576a78e14dca3706a8309db8326064887fa174b519111f3aabcb9702',
  'sensory-play': '807ff4e21af2c9d550a18cab42fda14cd3c0a9a4fba8743bd7a888931ee062de',
  shaving: '2778c42923b7cc3c3ba047b17c8cf93f05a79b78e5b688be72df472309692686',
  wireplay: '6e80bd340a29897b94cd5999cf7f63b0b39d2a397955a19a2605b40885a544a1',
  xylophilia: '4401c40caa0e6561546e4a899ab95d1aa27f7945c2042b86b4ed4b2fa69b2459',
};

// Exact source-tree removal authorized separately from the website release hold.
const removedEnvato = [
  'ablutophilia',
  'aftercare-room',
  'aquaphilia',
  'balloon-fetish',
  'board-member',
  'boot-fetish',
  'boss',
  'cat',
  'coulrophilia',
  'devil',
  'doctor',
  'fear-of-intimacy',
  'flirt',
  'fox',
  'human-trafficking',
  'hypno-bottom',
  'infidelity',
  'key-jewellery',
  'maid',
  'menorrhagia-heavy-periods',
  'miscarriage',
  'misgendering',
  'neoprene-clothing',
  'neurodivergence',
  'pirate',
  'prince',
  'princess',
  'professor',
  'queen',
  'queerbaiting',
  'retreat',
  'safety-shears',
  'sailor',
  'substance-use-disorder',
  'taskmaster',
  'testicle',
  'trauma',
  'uterus',
  'wax-top',
  'wet-room',
  'whistleblower-protection',
  'workplace-discrimination',
] as const;

const replacementDigests: Readonly<Record<string, string>> = {
  oppression: '8e2d725aee5019726a48ed079c80160914e225d7b611861276fa9f77b0ac0690',
  reparations: '547782a6867eb47391f61068fc0f10ec2fdd4547149212c497e2a6e2ae822b3c',
  femininity: 'e378e7723e9ba96f50564765787d05bc10c755d486fa76c829d9e39dd423b2da',
  duck: '06013eec76474842b5b37b3e1a44438bf2a029d60371d6559ce01b62cf848b69',
  'balloon-fetish': '2f13b70f9cb16530308cd07ed82d51e90735438db473e442e4dd6a7cd2927c02',
  puppet: '3c591b6ddf674fffa58a9da267d57ad9c56851915be5d198c2ece34354ef4f39',
  monogamous: '89c683ce231841ab98e09b603252850defb5db5fed99e0eb8ea74ab186a35d9c',
  'social-anxiety-disorder': 'fea487d67c58591db7543d48754a97b08eb54bc50c7765cb1a9a2a027ef5115a',
  homosexuality: 'd22d45f4643fb815f9ef743315b0caaf6ba969315b0875c6f3e9d8cb68b19a26',
  fox: '4054df103db55d70331ce5daffa7e6e1ef8166d5491fdc7ee38860c832ebcf4f',
  'chain-switch': '24fa46e6a52f837f07f1d3dc51cf4811253d2498ce463dbeff1d600e806bfe3d',
  auralist: '9d9f16d658e603db9ce1015ad8cab0d0dd2b1f52a4cf3c6a2dcd2e61da258042',
  princess: '120a4ba6f87a8b706be3a465c27cbccb83685a39acd0e6fd5a95ea1fa7d94ea8',
  'fire-play': 'fb7193b8aa54842826ba33b28148e0fd3816a8a159ba1432806ddb88b8257ea0',
  'leather-pony': 'f7a401fd93b960074573276d7e55a5d11982af4f0f5946f9b9fe47093d289aba',
  'pride-history': '58f6be90d0f959498182f7f685954597b6c08af5f0cb4b869cdb4c51b7ff8680',
  'section-28': '784fed726e05fdd1b42a534bcef967c879a339ace26fa2ca7c25b830b6dda1ce',
  'white-night-riots': 'c948c754f0cb3573b5b0820eda9c19d8f7fac463059a5e3ef8656bd2778236ab',
  'lavender-scare': 'b967d26044f067562b9880ae00dd08790ab6a765639f28a34b73783fb328490b',
  'workplace-discrimination': '808f26a0530ca02d0c2b4466ca8edf66fdef64871a893c046dab6c313cd5ab1e',
  'open-marriage': '71d5c33c4fc6f817bd03608737094c3811bf8c7a419e3178902ccc33e1b1d3f7',
  ghosting: '68870587970dfc71e56a4f61b509b9b4d12f107a185d66f56535e4ac50b98943',
  'lesbian-feminism': '18f0332da99d3103c1319d77781bd1a55c34450f4605eb17718c3450042ef830',
  maid: 'd1ab55fefcddb9c1b832a415f932b2bda6296fe6e06faf0ae850399c15af011d',
  'human-ashtray': '3adebf5b49f76bc61cc0001d75daa7280f48c682eadffe92337bc2742e3f9829',
  'leather-mistress': '4bc38d29b9d375b8254cb6bc130ed40b40c301dc0123360cb7a202aaab0f5f80',
  taskmaster: 'eb6e7d3765edf2011e265603d914bba969b400d6084e4f11249cd3d4048a27d8',
  professor: 'af03129dd19f31d59a33e43d386e6806cad02ee68d12bb750cee6e3a2de3b67e',
  pirate: '834a6310470a593ad3d4f3bda1110fd7489b07c6c4128da944581736c27d70f4',
  queen: 'a94b4006f5311a7e52115d6bc4bac7a1feda096215d8026157fa084799e2e7cb',
  companion: '2d55dfd285e26a1f02cc82e67f0141fb3e9ea87a272a95808096acc8d37a4a74',
  'best-friend': '447408ecd5f3af6594579651dad4fbe406214e4f8a1e95a64e83bcf356cfb7ab',
  wife: '29405ca8cfeb39b7b89b1973f9e7608d0fed7fec4c532cd3ff07ea7093f8ad4e',
  retreat: '0127898e8b6dc4fe0ed238cbcbe5d7f52862588db2f7dfae95ed9ed0ca4062bc',
  ropetober: 'fcb938ea4406b0c2287cee9ab208522e80ea300423d5637e01c18aff7f8b9577',
  relationship: 'bc10e2a2ac1a2bbdb68ef509a4177fdc66936ae5c32299c96aabdaa3fbead99a',
  girlfriend: 'd322d476f7e6ef76c109a178ab9771230ffb44e65ad20d37c82a4271837db22f',
  'leather-daddy': '2854564ba4aa98b825f37557c9d08faab8c6983bf3c9cd007003a60bbbdc385f',
  wireplay: 'be7ffcf29c233fb0e93f47998a0a9c539a599f0d2a09ac3c3e62fd71f26ef74a',
  'needle-play': 'f03802c0b29e464d157b01f9705bbb6d114f11d99be37adef654605888ab56cc',
  'rope-bondage-terms': '439b0e02ad70e9c7594e38421f83608ccafbc493a0fa238c562d046fde35c182',
  whip: '0022fb6f9e7797cb6cf38657e1a86319193177d2928732c165a66eafb5804e95',
  'board-member': '5cf35f4c2d063f13dcadd7380d8a2617e7c03b608fa77f41459b6ed6a986b3e2',
  doctor: 'a4891261aff25d7abe9d7990e3ebc746b6a6f58adab9047a83e7b46c4fdc7fdb',
  flirt: '4496511062dd2c552ba468c2d87adef123b312d5566835809dcfeecefe6a4b65',
  'life-partner': '392f5d608b581f33e723789b848ba0c69271730eaa9d6105c45f8899790c0772',
  'neoprene-clothing': 'a83912bc3e8479f73a05559199617a81f91968a8b16b23f8af69becd846d66b5',
  sailor: '15c3bf05f240b4d0296a248776dc98775e99203c3073cc6b301005c863331bc0',
  'wax-top': 'dde5484d49bb87e0ff3595c3d963564f78d638ae6c26b89541658d1e906a0af8',
  'aftercare-room': '16e81f4d3316178025d0b96c5ed431da0538d3baa9f3425d2ee256209148e5c0',
  aquaphilia: '9ea71ee767da1a00bfd095acab2f9959affbe7de4dd284ff33c0e83c157ee356',
  'boot-fetish': 'e8ca0b7f38bf399df9c3b9add058ee6e946bbfdf2a78b78012a6cf7eb1cded24',
  'chain-bondage': '365b1f201550cb5b94f4fec7cf7997f1aed533cc842384a4219dfb99528125d0',
  'cigarette-top': '6ddd61d6ef1112041db42bcee9420703267d952e1f99d26002d8d3e8ee79a67b',
  dandy: 'ed330ccfd4ce1985918c1c51b998ae675b62a2e711b4a5d85b2a6c112c15f1f3',
  'decorative-rope': 'af0ac454be8057195059cde54bee0dbe35028f5e38c7e448d53ba8600a12598c',
  decriminalization: '6e900228ddd13ffc9caa9468e893fa22ee86672ce959899597c7d056f68ac92e',
  hermit: 'a5c0454427efd1c13540af63204e2b2f47d05ede4f715aecd9ad78b11e35f8b7',
  'lavender-marriage': '00b6f01f48aed318c8c3b56bf42326ac5d483766f0f769010407480f2f583055',
  'leather-fetish': '18207904560f15869505369950ecfea98c643caa1f2decec62b3c3d04dae12f2',
  robot: '23c7ecd7d05d85490f7e42a278d8ade11f9ac7ca8d31fa43bdeb29c4c4b32673',
  'rope-jam': '255b87fc6e673e28ae993897701b41e64627a1cd92fffaf1945fa7182d1277cb',
  'wet-room': '3a54b6f13e64f8b50adce688179f7ee3f32a73a215a750615ca2c0afde88e806',
  'white-knight': 'd883e8fb7d19082381127920867a1562e5f081ef974f333bd86d72ff21d31c31',
  'fear-of-intimacy': '2b2ad82c06df6132843a5591ed0a11de771cd1e8fc94da7f65dace0e29b266e0',
  'menorrhagia-heavy-periods': 'fc7f566a228a569ade22f503ec657807dcbbcd86ca2b95d47963b98d8d7c47df',
  'safety-shears': '8985822b803f77bcc86a15d9cd68d62a0ed18cf0edd8cd1e19e22699501ed897',
  handfasted: '38366b123655fd9c83de3d04997052ec5ef6dd5441e82bb523db5fec02723bec',
  'key-jewellery': 'f8e6cd474accbf76c4a9636b7c4e4616fc9dfa4eb4ada4cfe9048f23333754bd',
  'phone-sex': 'ce4e5403fe419f461eb09af07d459247781f4d41230a624a27408eb994579a98',
  intimate: '21fc4f26db1480c626f827147e7c715975386295e48befbce63f20f5757f1751',
  lover: '5aa6f801618e17bb30827870a7db38b2bfc39ff3bfd263b96bf7bb3b61f3df80',
};

const held = new Set<string>(HELD_KNOWLEDGE_COVERS);
// Previously excluded source assets and Envato-only assets remain out of the public tree.
const sourceExcluded = new Set<string>([
  'angel',
  'auralism',
  'auralist',
  'boot-licking',
  'bromance',
  'chain-switch',
  'chain-top',
  'chew-toy',
  'clown',
  'companion',
  'deadnaming',
  'don-t-ask-don-t-tell',
  'duck',
  'dungeon',
  'femininity',
  'fidget-toy',
  'figging',
  'fire-play',
  'frog',
  'gaslighting',
  'gatekeeping',
  'gay-liberation-front-glf',
  'gentleman',
  'ghosting',
  'graphoerotica',
  'hammer',
  'heterosexuality',
  'homosexuality',
  'human-ashtray',
  'katoptronophilia',
  'lavender-scare',
  'leather-daddy',
  'leather-mistress',
  'lesbian-feminism',
  'melolagnia',
  'minority-stress',
  'needle-play',
  'open-marriage',
  'operation-soap',
  'oppression',
  'panic-disorder',
  'plushie',
  'pride-history',
  'psychrocism',
  'puddle',
  'red-flag-green-flag',
  'relationship',
  'reparations',
  'rope-bunny',
  'rope-dressing',
  'ropetober',
  'section-28',
  'self-efficacy',
  'sensory-play',
  'shackler',
  'shaving',
  'testosterone-replacement-therapy',
  'theanine',
  'tiger',
  'transmasculine',
  'wax-bottom',
  'white-night-riots',
  'wireplay',
  'xylophilia',
]);
const activeAdditions = Object.entries(candidateDigests).filter(
  ([slug]) => !held.has(slug) && !sourceExcluded.has(slug),
);

describe('Knowledge article photos', () => {
  it('excludes the exact release-held entries from every public cover registry', () => {
    expect(held.size).toBe(72);
    for (const slug of [...held, ...sourceExcluded]) {
      expect(candidateDigests[slug as keyof typeof candidateDigests], slug).toBeDefined();
      const digest = replacementDigests[slug];
      if (digest) {
        const file = `articles/${slug}-${digest.slice(0, 10)}`;
        expect(ARTICLE_PHOTOS[slug]?.file, slug).toBe(file);
        const bytes = readFileSync(`public/images/knowledge/${file}.webp`);
        expect(createHash('sha256').update(bytes).digest('hex'), slug).toBe(digest);
        expect(Object.values(candidateDigests)).not.toContain(digest);
      } else {
        expect(ARTICLE_PHOTOS[slug], slug).toBeUndefined();
      }
      expect(OBSERVANCE_PHOTOS[slug], slug).toBeUndefined();
      expect(KNOWLEDGE_TOPIC_MEDIA[slug], slug).toBeUndefined();
    }
    expect(activeAdditions).toHaveLength(39 + 74 + 67 + 165 - 64);
  });
  it('removes only the 42 Envato source files from the current public tree', () => {
    const removed = new Set<string>(removedEnvato);
    expect(removed.size).toBe(42);
    for (const slug of removed) {
      expect(held.has(slug), slug).toBe(true);
      expect(existsSync(`public/images/knowledge/articles/${slug}.webp`), slug).toBe(false);
    }
    for (const slug of held) {
      if (!removed.has(slug)) {
        expect(existsSync(`public/images/knowledge/articles/${slug}.webp`), slug).toBe(true);
      }
    }
  });
  it('keeps unverified assets out of the public cover registry and candidate tree', () => {
    for (const slug of pendingRights) {
      expect(ARTICLE_PHOTOS[slug], slug).toBeUndefined();
      expect(OBSERVANCE_PHOTOS[slug], slug).toBeUndefined();
      expect(KNOWLEDGE_TOPIC_MEDIA[slug], slug).toBeUndefined();
      expect(existsSync(`public/images/knowledge/articles/${slug}.webp`), slug).toBe(false);
    }
    expect(Object.keys(ARTICLE_PHOTOS).length + Object.keys(OBSERVANCE_PHOTOS).length).toBe(
      25 + activeAdditions.length + Object.keys(replacementDigests).length,
    );
  });
  it('keeps the exact 64 source exclusions out of the public registry and source tree', () => {
    expect(sourceExcluded.size).toBe(64);
    for (const slug of sourceExcluded) {
      expect(candidateDigests[slug as keyof typeof candidateDigests], slug).toBeDefined();
      expect(held.has(slug), slug).toBe(false);
      expect(existsSync(`public/images/knowledge/articles/${slug}.webp`), slug).toBe(false);
    }
    const stock = [...Object.values(ARTICLE_PHOTOS), ...Object.values(OBSERVANCE_PHOTOS)]
      .filter((photo) => photo !== undefined)
      .filter((photo) => new URL(photo.source).hostname === 'app.envato.com');
    expect(stock).toEqual([]);
  });
  it('serves the exact approved WebP for each additional article', () => {
    for (const [slug, digest] of activeAdditions) {
      expect(ARTICLE_PHOTOS[slug]?.file).toBe('articles/' + slug);
      const bytes = readFileSync(`public/images/knowledge/articles/${slug}.webp`);
      expect(createHash('sha256').update(bytes).digest('hex'), slug).toBe(digest);
    }
  });
  it('keeps each cover distinct from other articles and section headers', () => {
    const sections = [
      ...Object.values(KNOWLEDGE_CATEGORY_PHOTOS),
      ...Object.values(KNOWLEDGE_PHOTOS_BY_SECTION),
    ];
    const sources = new Set([
      ...sections.map((p) => p.source),
      ...Object.values(KNOWLEDGE_TOPIC_MEDIA).map((p) => p.source),
    ]);
    const files = new Set(sections.map((p) => p.file));
    for (const photo of [...Object.values(ARTICLE_PHOTOS), ...Object.values(OBSERVANCE_PHOTOS)]) {
      expect(photo).toBeDefined();
      if (!photo) continue;
      expect(photo.alt).toBeTruthy();
      expect(photo.credit.trim()).toBeTruthy();
      expect(photo.credit.endsWith(' · WebP rendition')).toBe(true);
      // This is a source/credit shape check, not proof of per-item rights.
      const source = new URL(photo.source);
      expect(source.protocol).toBe('https:');
      expect(source.username || source.password || source.port).toBe('');
      if (source.hostname === 'www.pexels.com') {
        expect(source.pathname).toMatch(/^\/photo\/(?:[^/]+-)?\d+\/$/);
        expect(photo.credit).toContain('Pexels');
      } else if (source.hostname === 'app.envato.com') {
        expect(source.pathname).toMatch(/^\/photos\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
        expect(photo.credit).toContain('Envato Elements');
      } else if (source.hostname === 'unsplash.com') {
        expect(source.pathname).toMatch(/^\/photos\/[A-Za-z0-9_-]+$/);
        expect(photo.credit).toContain('Unsplash');
      } else {
        expect(['commons.wikimedia.org', 'www.flickr.com']).toContain(source.hostname);
        expect(photo.license).toBeTruthy();
        if (photo.license === 'CC0') {
          expect(photo.licenseUrl).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
        } else {
          expect(photo.licenseUrl).toMatch(
            /^https:\/\/creativecommons\.org\/(?:licenses\/|publicdomain\/mark\/)/,
          );
        }
      }
      expect(sources.has(photo.source), photo.source).toBe(false);
      expect(files.has(photo.file), photo.file).toBe(false);
      expect(existsSync(`public/images/knowledge/${photo.file}.webp`), photo.file).toBe(true);
      sources.add(photo.source);
      files.add(photo.file);
    }
  });
  it('covers every currently approved awareness day and month', () => {
    for (const slug of [
      'bi-visibility-day',
      'coming-out-day',
      'idahobit',
      'lesbian-visibility-day',
      'lgbt-history-month',
      'pride-month',
      'spirit-day',
      'stonewall-anniversary',
      'transgender-day-of-remembrance',
      'transgender-day-of-visibility',
      'world-aids-day',
      'zero-discrimination-day',
    ]) {
      expect(OBSERVANCE_PHOTOS[slug], slug).toBeDefined();
    }
  });
  it('uses only the reviewed equipment photo for strap-on', () => {
    expect(KNOWLEDGE_TOPIC_MEDIA['strap-on']).toBeUndefined();
    expect(ARTICLE_PHOTOS['strap-on']?.source).toBe(
      'https://commons.wikimedia.org/wiki/File:2-strap_harness_with_pink_dildo_01.jpg',
    );
  });
  it('keeps mismatched images off sensitive terms', () => {
    for (const slug of [
      'sti-guide',
      'shibari',
      'harness',
      'sexual-response-cycle',
      'masturbation',
    ]) {
      expect(KNOWLEDGE_TOPIC_MEDIA[slug], slug).toBeUndefined();
      expect(ARTICLE_PHOTOS[slug], slug).toBeUndefined();
    }
  });
});
