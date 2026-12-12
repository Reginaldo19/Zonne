(function() {
  function send(data) {
    if (window.ZonnePush && window.ZonnePush.send) window.ZonnePush.send(data).catch(() => {});
  }
  
  window.ZonneNotif = {
    curtir: function(donoDoPost, meuPerfil, post) {
      if (!donoDoPost || donoDoPost === meuPerfil.id) return;
      send({
        target_user_id: donoDoPost,
        title: `${meuPerfil.full_name} curtiu a tua publicação`,
        body: 'Clica para ver',
        avatar: meuPerfil.avatar_url,
        image: post.media_url,
        url: `/feed.html?post=${post.id}`
      });
    },
    seguir: function(idDestino, meuPerfil) {
      if (!idDestino || idDestino === meuPerfil.id) return;
      send({
        target_user_id: idDestino,
        title: 'Novo seguidor',
        body: `${meuPerfil.full_name} começou a seguir-te`,
        avatar: meuPerfil.avatar_url,
        url: `/perfil.html?id=${meuPerfil.id}`
      });
    },
    aceitarAmizade: function(idDestino, meuPerfil) {
      if (!idDestino || idDestino === meuPerfil.id) return;
      send({
        target_user_id: idDestino,
        title: 'Pedido aceite',
        body: `${meuPerfil.full_name} aceitou o teu pedido`,
        avatar: meuPerfil.avatar_url,
        url: `/perfil.html?id=${meuPerfil.id}`
      });
    },
    mensagem: function(idDestino, meuPerfil, texto, chatId) {
      if (!idDestino || idDestino === meuPerfil.id) return;
      send({
        target_user_id: idDestino,
        title: meuPerfil.full_name,
        body: texto || 'Enviou-te um anexo',
        avatar: meuPerfil.avatar_url,
        url: `/chat.html?chat=${chatId}`
      });
    }
  };
})();