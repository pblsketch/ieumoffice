import type { zh } from './zh'

export const tr = {
  webdavNav: 'WebDAV',
  webdavDesc:
    'Dosyalarını burada açmak için bir WebDAV sunucusu (Nextcloud veya Synology NAS gibi) bağlayın. Kaydettiğinizde değişiklikler sunucuya geri gönderilir.',
  webdavNoServers: 'Henüz bağlı sunucu yok.',
  webdavAdd: 'Sunucu ekle',
  webdavFieldName: 'Ad',
  webdavFieldUrl: 'Sunucu adresi',
  webdavFieldUser: 'Kullanıcı adı',
  webdavFieldPassword: 'Parola veya uygulama parolası',
  webdavUserHint: 'Sunucu oturum açmayı gerektirmiyorsa kullanıcı adını boş bırakın.',
  webdavInsecureWarn:
    'Bu, şifrelenmemiş bir HTTP bağlantısıdır. Parola ve dosyalar ağda okunabilir biçimde geçer.',
  webdavInsecureConfirm: 'Riski anlıyorum ve HTTP kullanmak istiyorum',
  webdavSave: 'Bağlan',
  webdavCancel: 'İptal',
  webdavChecking: 'Bağlantı denetleniyor…',
  webdavRemove: 'Sunucuyu kaldır',
  webdavRemoveConfirm:
    'Bu sunucunun bağlantısı bu bilgisayardan kaldırılsın mı? Sunucudaki dosyalar silinmez.',
  webdavRemoveYes: 'Kaldır',
  webdavRemoveKept:
    '{count} dosya kopyası bu bilgisayarda kalır (henüz yüklenmemiş değişiklikler veya hâlâ açık olanlar), konum: {folder}. Bunlar bir daha hiçbir yere gönderilmez.',
  webdavNeedPassword: 'Bu bilgisayar parolayı şifreli olarak saklayamadı. Lütfen yeniden girin.',
  webdavNotPersisted:
    'Bu bilgisayar parolayı şifreli olarak saklayamıyor; uygulama kapandıktan sonra yeniden girmeniz gerekir.',
  webdavPrivacy:
    'Parola yalnızca bu bilgisayarda, sistem şifrelemesiyle saklanır. Dosyalar, siz açtığınızda veya kaydettiğinizde yalnızca bu bilgisayar ile girdiğiniz sunucu arasında dolaşır.',
  webdavEmptyTitle: 'Bağlı WebDAV sunucusu yok',
  webdavEmptyBody:
    'Ayarlar → Entegrasyonlar bölümünden bir sunucu ekleyin; sonra dosyalarına buradan göz atıp açabilirsiniz.',
  webdavOpenSettings: 'Ayarları aç',
  webdavRoot: 'Kök',
  webdavFolderEmpty: 'Bu klasör boş.',
  webdavLoading: 'Yükleniyor…',
  webdavRefresh: 'Yenile',
  webdavUnsupported: 'Uygulama bu biçimi açamaz',
  webdavOpening: 'Açılıyor…',
  webdavServer: 'Sunucu',
  webdavErrUrl: 'Bu adres geçerli değil. https:// veya http:// ile başlayan tam adresi girin.',
  webdavErrInsecure: 'Şifrelenmemiş HTTP bağlantısını kullanmadan önce onay kutusunu işaretleyin.',
  webdavErrAuth:
    'Sunucu oturum açmayı reddetti. Kullanıcı adını ve parolayı denetleyin (birçok hizmet uygulama parolası ister).',
  webdavErrNotFound: 'Bu klasör veya dosya sunucuda yok.',
  webdavErrForbidden: 'Bu hesabın bunu yapmaya izni yok.',
  webdavErrNetwork: 'Sunucuya ulaşılamıyor. Adresi ve ağınızı denetleyin.',
  webdavErrLimit: 'En fazla 10 sunucu bağlayabilirsiniz.',
  webdavErrTooLarge: 'Dosya açılamayacak kadar büyük.',
  webdavErrRateLimit: 'Sunucu daha sonra yeniden denemenizi istedi.',
  webdavErrLocked: 'Dosya başka biri tarafından kilitlenmiş.',
  webdavErrDisk: 'Dosya bu bilgisayara kaydedilemedi.',
} satisfies Record<keyof typeof zh, string>
