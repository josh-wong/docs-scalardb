// This file contains the notifications data and a function to retrieve it.
// The notifications are stored in an array of objects, each containing a message in multiple languages and URLs for those messages.
const notificationsList = [
  // {
  //   message: {
  //     en: 'XXX',
  //     ja: 'XXX'
  //   },
  //   url: {
  //     en: 'XXX?utm_source=docs-site&utm_medium=notifications',
  //     ja: 'XXX?utm_source=docs-site&utm_medium=notifications'
  //   },
  //   unread: true
  // },
  // {
  //   message: {
  //     en: 'Blog post: ScalarDB 3.19 has been released!',
  //     ja: 'ブログ記事: ScalarDB 3.19 をリリースしました！'
  //   },
  //   url: {
  //     en: 'XXX?utm_source=docs-site&utm_medium=notifications',
  //     ja: 'XXX?utm_source=docs-site&utm_medium=notifications'
  //   },
  //   unread: true
  // },
  {
    message: {
      en: 'Blog post: Reliable workflows across microservices with ScalarDB Saga',
      ja: 'ブログ記事: ScalarDB Saga によるマイクロサービス間の信頼性の高いワークフローの実現'
    },
    url: {
      en: 'https://medium.com/scalar-engineering/reliable-workflows-across-microservices-by-using-scalardb-saga-4d608d33a5e1?utm_source=docs-site&utm_medium=notifications',
      ja: 'https://medium.com/scalar-engineering-ja/scalardb-saga-%E3%81%AB%E3%82%88%E3%82%8B%E3%83%9E%E3%82%A4%E3%82%AF%E3%83%AD%E3%82%B5%E3%83%BC%E3%83%93%E3%82%B9%E9%96%93%E3%81%AE%E4%BF%A1%E9%A0%BC%E6%80%A7%E3%81%AE%E9%AB%98%E3%81%84%E3%83%AF%E3%83%BC%E3%82%AF%E3%83%95%E3%83%AD%E3%83%BC%E3%81%AE%E5%AE%9F%E7%8F%BE-c9c2cc82af15?utm_source=docs-site&utm_medium=notifications'
    },
    unread: true
  },
  {
    message: {
      en: 'Create an application that uses the Microservice Transaction API',
      ja: 'Microservice Transaction API を使用するアプリケーションを作成する'
    },
    url: {
      en: 'scalardb-samples/microservice-transaction-sample-with-cluster?utm_source=docs-site&utm_medium=notifications',
      ja: 'scalardb-samples/microservice-transaction-sample-with-cluster?utm_source=docs-site&utm_medium=notifications'
    },
    unread: true
  },
  {
    message: {
      en: 'Control user access via OIDC-based JWT access tokens',
      ja: 'OIDC ベースの JWT アクセストークンを用いてユーザーアクセスを制御する'
    },
    url: {
      en: 'scalardb-cluster/control-access-via-oidc-based-jwt-tokens?utm_source=docs-site&utm_medium=notifications',
      ja: 'scalardb-cluster/control-access-via-oidc-based-jwt-tokens?utm_source=docs-site&utm_medium=notifications'
    },
    unread: true
  },
  {
    message: {
      en: 'Authenticate and authorize users in ScalarDB Analytics',
      ja: 'ScalarDB Analytics でユーザーを認証と認可する'
    },
    url: {
      en: 'scalardb-analytics/authentication-and-authorization?utm_source=docs-site&utm_medium=notifications',
      ja: 'scalardb-analytics/authentication-and-authorization?utm_source=docs-site&utm_medium=notifications'
    },
    unread: true
  },
  {
    message: {
      en: 'Learn about transaction metadata decoupling',
      ja: 'トランザクションメタデータ分離について学ぶ'
    },
    url: {
      en: 'consensus-commit?utm_source=docs-site&utm_medium=notifications#transaction-metadata-decoupling',
      ja: 'consensus-commit?utm_source=docs-site&utm_medium=notifications#%E3%83%88%E3%83%A9%E3%83%B3%E3%82%B6%E3%82%AF%E3%82%B7%E3%83%A7%E3%83%B3%E3%83%A1%E3%82%BF%E3%83%87%E3%83%BC%E3%82%BF%E5%88%86%E9%9B%A2'
    },
    unread: true
  },
  {
    message: {
      en: 'Query databases by using natural language with ScalarDB MCP Server',
      ja: 'ScalarDB MCP Server を使用して自然言語でデータベースをクエリする'
    },
    url: {
      en: 'scalardb-mcp-server/getting-started-with-scalardb-mcp-server?utm_source=docs-site&utm_medium=notifications',
      ja: 'scalardb-mcp-server/getting-started-with-scalardb-mcp-server?utm_source=docs-site&utm_medium=notifications'
    },
    unread: true
  }
];


// Helper function to generate a simple hash for notification content.
const generateContentHash = (notification) => {
  // Create a string representing the notification content.
  const contentString = JSON.stringify({
    message: notification.message,
    url: notification.url
  });

  // Generate a simple hash.
  let hash = 0;
  for (let i = 0; i < contentString.length; i++) {
    const char = contentString.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer.
  }

  return hash.toString();
};

// Update the getNotifications function to handle both single URL and language-specific URLs, and prepend the correct base URL for relative paths.
export const getNotifications = (language = 'en') => {
  const totalNotifications = notificationsList.length;

  // Define base URLs for different languages.
  const baseUrls = {
    en: '/docs/latest/',
    ja: '/ja-jp/docs/latest/'
  };

  const currentDomain = 'scalardb.scalar-labs.com';

  // Get stored content hashes, if any.
  let storedHashes = {};
  let storedVersions = {};

  if (typeof window !== 'undefined') {
    try {
      const hashesJson = localStorage.getItem('notificationContentHashes');
      if (hashesJson) {
        storedHashes = JSON.parse(hashesJson);
      }

      const versionsJson = localStorage.getItem('notificationVersions');
      if (versionsJson) {
        storedVersions = JSON.parse(versionsJson);
      }
    } catch (e) {
      console.error('Error retrieving notification metadata:', e);
    }
  }

  // Calculate current hashes and check for changes.
  const currentHashes = {};
  const currentVersions = {};

  notificationsList.forEach((notification, index) => {
    const id = totalNotifications - index;
    const contentHash = generateContentHash(notification);
    currentHashes[id] = contentHash;

    // This if is for if a stored hash is stored for this notification ID.
    if (id in storedHashes) {
      // If the content has changed, increment the version.
      if (storedHashes[id] !== contentHash) {
        currentVersions[id] = (storedVersions[id] || 1) + 1;
      } else {
        // Otherwise, if the content hasn't changed, keep the same version.
        currentVersions[id] = storedVersions[id] || 1;
      }
    } else {
      // If this is the first tirst time seeing this notification, use the default version 1.
      currentVersions[id] = 1;
    }
  });
  
  // Store the current hashes and versions for future comparison.
  if (typeof window !== 'undefined') {
    localStorage.setItem('notificationContentHashes', JSON.stringify(currentHashes));
    localStorage.setItem('notificationVersions', JSON.stringify(currentVersions));
  }

  return notificationsList
    .map((notification, index) => {
      const id = totalNotifications - index;

      // Get the appropriate URL for the language.
      let url = typeof notification.url === 'object' 
        ? notification.url[language] || notification.url.en 
        : notification.url;

      // If the URL is relative (doesn't start with http), prepend the appropriate base URL.
      if (url && !url.startsWith('http')) {
        url = baseUrls[language] + url;
      }

      // Check if the link is external by checking the domain.
      const isExternal = url.startsWith('http') && !url.includes(currentDomain);

      return {
        id: id,
        message: notification.message[language] || notification.message.en,
        url: url,
        isExternal: isExternal,
        unread: notification.unread,
        // Use the dynamically determined version.
        version: currentVersions[id] || 1
      };
    })
    .sort((a, b) => b.id - a.id);
};

// Utility function that detects the language from the URL path.
export const detectLanguage = () => {
  if (typeof window !== 'undefined') {
    return window.location.pathname.includes('ja-jp') ? 'ja' : 'en';
  }
  return 'en'; // Default notifications to English if Japanese is not detected for some reason.
};
